import { useEffect, useMemo, useRef, useState } from 'react'
import { DrawingUtils, PoseLandmarker } from '@mediapipe/tasks-vision'
import { MAX_ANALYSIS_FPS } from '../pose/analyzeVideo'
import { analyzeSwings } from '../pose/analyzeSwings'
import { detectFrameRateOfUrl } from '../pose/frameRate'
import { getPoseLandmarker } from '../pose/poseLandmarker'
import { frameMetrics } from '../analysis/angles'
import { styleScore, swingSummary } from '../analysis/scoring'
import { drawArcadeOverlay } from './arcadeOverlay'
import { drawMotionTrail } from './motionTrail'
import { createAnalyzedPlayback, EMPTY_REPLAY, REPLAY_START_SWINGS } from './analyzedPlayback'

// Clips up to this long are searched for swings whole. Longer ones are
// searched in a range the player picks, because even the quick search for
// swings takes time for every second of video.
const MAX_RANGE_SECONDS = 60
// How much is searched after "Start here" on a long clip.
const DEFAULT_RANGE_SECONDS = 30
const MIN_BOX_PX = 20
const BODY_JOINTS = new Set([11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28])
const BODY_CONNECTIONS = PoseLandmarker.POSE_CONNECTIONS.filter(
  ({ start, end }) => BODY_JOINTS.has(start) && BODY_JOINTS.has(end),
)

const PATH_LABELS = { topspin: 'low to high (topspin)', flat: 'flat', slice: 'high to low (slice)' }

// How many times slower than real life the clip plays.
const CLIP_SPEEDS = [
  { value: 1, label: 'Normal' },
  { value: 2, label: 'Slow-mo ½' },
  { value: 4, label: 'Slow-mo ¼' },
  { value: 8, label: 'Slow-mo ⅛' },
]

const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`

// The Analyze button's text while analysis runs.
function progressLabel(progress) {
  if (!progress) return 'Starting…'
  const pct = `${Math.round(progress.fraction * 100)}%`
  if (progress.step === 'player') return 'Locating player…'
  if (progress.step === 'finding') return `${progress.checking ? 'Taking a closer look' : 'Finding swings'}… ${pct}`
  if (progress.swings > 1) return `Analyzing swing ${progress.swing + 1} of ${progress.swings}… ${pct}`
  return `Analyzing… ${pct}`
}

const fmt = (v, digits, unit = '') => (v === null || v === undefined ? '–' : `${v.toFixed(digits)}${unit}`)

export default function SwingAnalyzer() {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const dragStartRef = useRef(null)
  // Stops the analysis in progress, when a new clip is chosen.
  const abortRef = useRef(null)
  // The clip's frame rate, measured in the background when the clip loads.
  const fpsPromiseRef = useRef(null)
  const scanCacheRef = useRef(new Map())
  const drawRef = useRef(null)
  const playbackRef = useRef(null)

  const [videoUrl, setVideoUrl] = useState(null)
  const [handedness, setHandedness] = useState('right')
  const [status, setStatus] = useState('idle') // idle | analyzing | done | error
  // What the analysis is doing: { step, swing, swings, fraction } (see analyzeSwings).
  const [progress, setProgress] = useState(null)
  // The analyzed swings, each { start, end, peakTime, frames }, filled in
  // one by one as they finish.
  const [swings, setSwings] = useState([])
  const [error, setError] = useState(null)
  const [current, setCurrent] = useState(null)
  // The area around the player, in video pixels: { x, y, w, h }.
  const [box, setBox] = useState(null)
  const [selecting, setSelecting] = useState(false)
  // Frames per second the swings were analyzed at.
  const [fps, setFps] = useState(null)
  const [slowMotion, setSlowMotion] = useState(1)
  // A contact frame chosen by hand, or null to use the automatic one.
  const [contactIndex, setContactIndex] = useState(null)
  // The part of the clip to analyze, in seconds: { start, end }.
  const [range, setRange] = useState(null)
  // Which swing the panels describe.
  const [swingIndex, setSwingIndex] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playback, setPlayback] = useState(EMPTY_REPLAY)
  const [previewTime, setPreviewTime] = useState(0)
  const [fileName, setFileName] = useState('')

  // The chosen swing's summary, recomputed when it arrives or a setting changes.
  const summaries = useMemo(
    () => swings.map((chosen, index) =>
      fps ? swingSummary(chosen.frames, handedness, fps, {
            slowMotion,
            contactIndex: index === swingIndex ? contactIndex : null,
            nearTime: chosen.peakTime,
          })
        : null),
    [swings, handedness, fps, slowMotion, contactIndex, swingIndex],
  )
  const summary = summaries[swingIndex] ?? null
  const scores = useMemo(() => summaries.map(styleScore), [summaries])
  const score = scores[swingIndex] ?? null

  function onFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    abortRef.current?.abort()
    playbackRef.current?.reset()
    scanCacheRef.current.clear()
    setSwings([])
    setCurrent(null)
    setError(null)
    setBox(null)
    setContactIndex(null)
    setSwingIndex(0)
    setRange(null)
    setSelecting(false)
    setStatus('idle')
    setFps(null)
    setPlayback(EMPTY_REPLAY)
    setPreviewTime(0)
    setFileName(file.name)
    setDuration(0)
    setProgress(null)
    const url = URL.createObjectURL(file)
    const probe = detectFrameRateOfUrl(url)
    fpsPromiseRef.current = probe
    setVideoUrl(url)
  }

  // Keep the overlay canvas the same size as the video, in video pixels.
  function syncCanvasSize() {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || !video.videoWidth) return false
    if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth
    if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight
    return true
  }

  function onLoadedMetadata() {
    syncCanvasSize()
    const video = videoRef.current
    setDuration(video.duration)
    setRange({ start: 0, end: Math.min(video.duration, MAX_RANGE_SECONDS) })
  }

  // Analyze from the current moment: the next DEFAULT_RANGE_SECONDS, or up to
  // the current end if that is still after this point and not too far.
  function startHere() {
    const video = videoRef.current
    const start = video.currentTime
    let end = range?.end ?? video.duration
    if (end <= start + 0.5 || end - start > MAX_RANGE_SECONDS) {
      end = Math.min(start + DEFAULT_RANGE_SECONDS, video.duration)
    }
    setRange({ start, end })
  }

  function endHere() {
    const video = videoRef.current
    const end = video.currentTime
    let start = range?.start ?? 0
    if (end <= start + 0.5) return
    if (end - start > MAX_RANGE_SECONDS) start = end - MAX_RANGE_SECONDS
    setRange({ start, end })
  }

  async function onAnalyze() {
    playbackRef.current?.reset()
    videoRef.current.pause()
    abortRef.current?.abort()
    const abort = new AbortController()
    abortRef.current = abort
    setSelecting(false)
    setStatus('analyzing')
    setProgress(null)
    setSwings([])
    setError(null)
    setContactIndex(null)
    setSwingIndex(0)
    let lastProgressTime = 0
    let lastProgressStage = ''
    try {
      const videoFps = await fpsPromiseRef.current
      abort.signal.throwIfAborted()
      const analysisFps = videoFps / Math.ceil(videoFps / MAX_ANALYSIS_FPS)
      setFps(analysisFps)
      const found = await analyzeSwings(videoUrl, analysisFps, {
        range,
        videoFps,
        playerBox: box,
        handedness,
        slowMotion,
        scanCache: scanCacheRef.current,
        signal: abort.signal,
        onProgress: (next) => {
          const stage = `${next.step}:${next.swing ?? ''}:${next.checking ?? false}`
          const now = performance.now()
          if (!abort.signal.aborted && (stage !== lastProgressStage || next.fraction === 1 || now - lastProgressTime >= 100)) {
            lastProgressStage = stage
            lastProgressTime = now
            setProgress(next)
          }
        },
        onSwing: (swing) => {
          if (!abort.signal.aborted && swing.frames.some((frame) => frame.landmarks && frame.worldLandmarks)) {
            setSwings((prev) => [...prev, swing])
          }
        },
      })
      abort.signal.throwIfAborted()
      if (!found.some((swing) => swing.frames.some((frame) => frame.landmarks && frame.worldLandmarks))) {
        setError(
          'Couldn’t get a reliable swing track. Open Clip settings to focus on the player or choose a clearer section.',
        )
      }
      setStatus('done')
    } catch (err) {
      if (abort.signal.aborted) return
      console.error(err)
      setError('Pose analysis failed. Check the console for details.')
      setStatus('error')
    }
  }

  function startRedraw() {
    playbackRef.current?.reset()
    abortRef.current?.abort()
    setSwings([])
    setCurrent(null)
    setBox(null)
    setContactIndex(null)
    setSelecting(true)
    setStatus('idle')
    videoRef.current?.scrollIntoView({ block: 'center' })
  }

  // ---- Drawing the player box with the mouse or a finger ----

  function toVideoPixels(e) {
    const canvas = canvasRef.current
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  function boxFrom(a, b) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(a.x - b.x),
      h: Math.abs(a.y - b.y),
    }
  }

  function onPointerDown(e) {
    if (!selecting || !syncCanvasSize()) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragStartRef.current = toVideoPixels(e)
    setBox(null)
  }

  function onPointerMove(e) {
    if (!selecting || !dragStartRef.current) return
    setBox(boxFrom(dragStartRef.current, toVideoPixels(e)))
  }

  function onPointerUp(e) {
    if (!selecting || !dragStartRef.current) return
    const b = boxFrom(dragStartRef.current, toVideoPixels(e))
    dragStartRef.current = null
    if (b.w < MIN_BOX_PX || b.h < MIN_BOX_PX) {
      setBox(null)
      return
    }
    setBox(b)
    setSelecting(false)
  }

  // ---- Drawing the overlay ----

  function draw() {
    const canvas = canvasRef.current
    if (!syncCanvasSize()) return
    const ctx = canvas.getContext('2d')
    const lineWidth = Math.max(2, canvas.width / 400)

    if (swings.length === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      // Before analysis: show the player box, if there is one.
      if (box) {
        ctx.strokeStyle = '#c8f560'
        ctx.lineWidth = lineWidth
        ctx.setLineDash([lineWidth * 4, lineWidth * 3])
        ctx.strokeRect(box.x, box.y, box.w, box.h)
        ctx.setLineDash([])
      }
      return
    }

    if (videoRef.current.seeking || videoRef.current.readyState < 2) return
    const here = locate()
    if (!here) {
      setCurrent(null)
      return
    }
    const { frames } = swings[here.swing]
    const index = here.index
    const frame = frames[index]

    // Paint the source and overlay together only for a completed window.
    // During buffering or a seek the previous annotated frame stays visible.
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height)
    if (frame?.landmarks) {
      const drawing = new DrawingUtils(ctx)
      drawing.drawConnectors(frame.landmarks, BODY_CONNECTIONS, {
        color: 'rgba(200, 245, 96, 0.75)',
        lineWidth: lineWidth * 1.3,
      })
      drawing.drawLandmarks(frame.landmarks.filter((_, i) => BODY_JOINTS.has(i)), { color: '#eefbf0', radius: lineWidth * 0.8 })
    }
    const displayScale = canvas.width / (canvas.clientWidth || canvas.width)
    drawMotionTrail(ctx, { frames, index, handedness, slowMotion, scale: displayScale })
    // Speeds are known for the swing the panels describe.
    const motion = summaries[here.swing]?.motion
    const speed = motion?.speeds[index]
    const next = { ...frameMetrics(frame, handedness), wristSpeedMph: speed ?? null }
    drawArcadeOverlay(ctx, {
      frame,
      handedness,
      motion,
      slowMotion,
      swingNumber: here.swing + 1,
      scale: displayScale,
      summary: summaries[here.swing],
      score: scores[here.swing],
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    })
    // A paused frame can be redrawn after every render. Reuse its state when
    // the measurements haven't changed, otherwise drawing triggers itself.
    setCurrent((previous) =>
      previous && Object.keys(next).every((key) => Object.is(previous[key], next[key]))
        ? previous
        : next,
    )
  }

  // The analyzed swing and frame the video is showing right now, as
  // { swing, index }, or null if the video is not inside an analyzed swing.
  function locate() {
    const video = videoRef.current
    if (!video || !fps) return null
    const t = video.currentTime
    const swing = swings.findIndex((sw) => t >= sw.start && t < sw.end)
    if (swing === -1) return null
    const { frames } = swings[swing]
    // Frames sit at the middle of each 1/fps step from the first one.
    const index = Math.floor((t - frames[0].time) * fps + 0.5)
    return index >= 0 && index < frames.length ? { swing, index } : null
  }

  // The frame index within the chosen swing the video is showing, or -1.
  function currentIndex() {
    const here = locate()
    return here && here.swing === swingIndex ? here.index : -1
  }

  function chooseSwing(k) {
    setSwingIndex(k)
    setContactIndex(null)
    const swing = swings[k]
    if (swing) seekVideo(swing.peakTime ?? swing.start)
  }

  // Jump to a frame of the chosen swing.
  function jumpTo(index) {
    const frame = swings[swingIndex]?.frames[index]
    if (frame) seekVideo(frame.time)
  }

  function seekVideo(time) {
    const video = videoRef.current
    if (!video) return
    playbackRef.current?.seekSource(time)
  }

  // Redraw while the video plays, and when it is paused or scrubbed.
  // Start loading the pose model right away, while the player picks a clip.
  // Errors are shown later if analysis still cannot load it.
  useEffect(() => {
    getPoseLandmarker().catch(() => {})
  }, [])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (videoUrl) URL.revokeObjectURL(videoUrl)
    }
  }, [videoUrl])

  useEffect(() => {
    drawRef.current = draw
  })

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let rafId
    const player = createAnalyzedPlayback(video, {
      onState: setPlayback,
      onSwing: (index) => { setSwingIndex(index); setContactIndex(null) },
    })
    playbackRef.current = player
    const redraw = () => {
      player.tick()
      drawRef.current?.()
    }
    const loop = () => {
      redraw()
      if (!video.paused && !video.ended) rafId = requestAnimationFrame(loop)
    }
    const onPlay = () => {
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(loop)
    }
    video.addEventListener('play', onPlay)
    video.addEventListener('seeked', redraw)
    video.addEventListener('pause', redraw)
    const resize = new ResizeObserver(redraw)
    resize.observe(video)
    if (!video.paused) onPlay()
    redraw()
    return () => {
      cancelAnimationFrame(rafId)
      video.removeEventListener('play', onPlay)
      video.removeEventListener('seeked', redraw)
      video.removeEventListener('pause', redraw)
      resize.disconnect()
      player.dispose()
      if (playbackRef.current === player) playbackRef.current = null
    }
  }, [videoUrl])

  useEffect(() => {
    drawRef.current?.()
  }, [swings, box, handedness, summaries, swingIndex, slowMotion])


  useEffect(() => {
    playbackRef.current?.update(swings, {
      analyzing: status === 'analyzing',
      complete: status === 'done' || status === 'error',
    })
  }, [swings, status, videoUrl])

  const finished = status === 'done' && swings.length > 0
  const hasResults = playback.ready && swings.length > 0

  function previewFrame(time) {
    playbackRef.current?.reset()
    setSwings([])
    setCurrent(null)
    setStatus('idle')
    setPreviewTime(time)
    videoRef.current.currentTime = time
  }

  function cancelAnalysis() {
    playbackRef.current?.pause()
    abortRef.current?.abort()
    setStatus(swings.length ? 'done' : 'idle')
    setProgress(null)
  }

  return (
    <section className="analyzer">
      <div className="controls primary-actions">
        <label className="file">
          <input type="file" accept="video/*" onChange={onFile} />
          <span>{videoUrl ? 'Change clip' : 'Choose clip'}</span>
        </label>
        <button onClick={status === 'analyzing' ? cancelAnalysis : onAnalyze} disabled={!videoUrl || !duration || selecting}>
          {status === 'analyzing' ? 'Cancel analysis' : finished ? 'Analyze again' : 'Analyze swing'}
        </button>
      </div>

      {videoUrl && (
        <details className="clip-settings">
          <summary>Clip settings <span className="muted small">{handedness === 'left' ? 'Left-handed' : 'Right-handed'} · {CLIP_SPEEDS.find((speed) => speed.value === slowMotion)?.label}</span></summary>
          <div className="settings-fields">
            <label>Hitting hand <select disabled={status === 'analyzing'} value={handedness} onChange={(e) => setHandedness(e.target.value)}><option value="right">Right</option><option value="left">Left</option></select></label>
            <label>Clip speed <select disabled={status === 'analyzing'} value={slowMotion} onChange={(e) => setSlowMotion(Number(e.target.value))}>{CLIP_SPEEDS.map((speed) => <option key={speed.value} value={speed.value}>{speed.label}</option>)}</select></label>
          </div>
          <p className="muted small">Use the slow-mo setting if your recording plays slower than real life.</p>
          <button className="secondary" disabled={status === 'analyzing'} onClick={startRedraw}>{box ? 'Redraw player box' : 'Focus on player'}</button>
          <p className="muted small">The player is located automatically. Use this to choose a different player or correct the focus.</p>
          {duration > MAX_RANGE_SECONDS && range && <>
            <label className="preview-seek">Preview frame <input type="range" min="0" max={duration} step="0.1" value={previewTime} disabled={status === 'analyzing'} onChange={(e) => previewFrame(Number(e.target.value))} /></label>
            <div className="range">
            <span>Analyze {clock(range.start)}–{clock(range.end)}</span>
            <button className="secondary" disabled={status === 'analyzing'} onClick={startHere}>Start at playhead</button>
            <button className="secondary" disabled={status === 'analyzing'} onClick={endHere}>End at playhead</button>
          </div></>}
        </details>
      )}
      {videoUrl && <p className="clip-caption muted small">{fileName}{duration > MAX_RANGE_SECONDS && range ? ` · Selected ${clock(range.start)}–${clock(range.end)}` : ''}</p>}
      {selecting && <div className="selection-hint"><span>Drag around the player, leaving room for the hitting arm.</span><button className="secondary" onClick={() => setSelecting(false)}>Cancel selection</button></div>}
      {status === 'analyzing' && <div className="analysis-progress" role="status">
        <span className="small">{progressLabel(progress)}</span>
        <progress max="1" value={progress?.fraction ?? 0} aria-label="Analysis progress" />
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      {videoUrl && <div className="stage">
        <video ref={videoRef} src={videoUrl} className={swings.length ? 'replay-source' : ''} muted playsInline preload="auto" disablePictureInPicture disableRemotePlayback tabIndex={-1} onContextMenu={(e) => e.preventDefault()} onLoadedMetadata={onLoadedMetadata} aria-hidden="true" />
        <canvas ref={canvasRef} role="img" aria-label="Annotated swing replay" className={selecting ? 'selecting' : ''} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} />
        {!selecting && !playback.ready && <div className="replay-gate" role="status">{status === 'analyzing' ? `Preparing smooth replay · ${playback.count} / ${REPLAY_START_SWINGS} swings ready` : 'Analyze your clip to unlock the replay'}</div>}
        {playback.mode === 'buffering' && <div className="replay-gate" role="status">Building a smoother replay · {playback.buffered} / {playback.bufferTarget} swings ready</div>}
      </div>}
      {videoUrl && !selecting && <div className="replay-controls">
        <button className="secondary replay-play" disabled={!playback.ready} onClick={() => playbackRef.current?.toggle()}>{playback.wantsPlay ? 'Pause' : 'Play'}</button>
        <input type="range" min="0" max={Math.max(0.01, playback.duration)} step="0.01" value={Math.min(playback.position, playback.duration)} disabled={!playback.ready} onChange={(e) => playbackRef.current?.seek(Number(e.target.value))} aria-label="Analyzed replay position" />
        <span className="muted small">{clock(playback.position)} / {clock(playback.duration)}</span>
      </div>}
      {hasResults && <p className="replay-caption muted small">{playback.count} analyzed swing{playback.count === 1 ? '' : 's'}{status === 'analyzing' ? ' · analyzing more in the background' : ''} · idle gaps skipped</p>}

      {hasResults && <div className="results">
        {swings.length > 1 && <label className="swing-picker">Swing <select value={swingIndex} onChange={(e) => chooseSwing(Number(e.target.value))}>{swings.map((swing, index) => <option key={swing.start} value={index}>Swing {index + 1} · {clock(swing.peakTime ?? swing.start)}</option>)}</select></label>}
        <section className="panel style-score">
          <div className="result-heading"><h2>Style score <span className="muted small">· experimental</span></h2><div><span className="score-total">{score?.total ?? '–'}</span><span className="muted"> / 100</span></div></div>
          {score?.reason && <p className="warning">{score.reason}</p>}
          {score?.focus && <p className="small"><strong>Review next: {score.focus.label}.</strong> {score.focus.feedback}</p>}
          {summary?.motion && <dl className="swing-stats">
            <div><dt>Wrist speed</dt><dd>{fmt(summary.motion.wristSpeedMph, 0, ' mph')}</dd></div>
            <div><dt>Swing path</dt><dd>{fmt(summary.motion.pathAngle, 0, '°')}</dd></div>
            <div><dt>Knee bend</dt><dd>{fmt(summary.lowestKneeAngle, 0, '°')}</dd></div>
          </dl>}
          {score && <details className="result-details"><summary>Score breakdown</summary>
            <ul className="score-parts">{score.parts.map((part) => <li key={part.id}><div className="score-part-heading"><strong>{part.label}</strong><span>{part.points ?? '–'} / {part.max}</span></div>{part.points !== null && <meter min="0" max={part.max} value={part.points} aria-label={part.label} />}<p className="muted small">{part.observed ?? 'More reliable frames needed'}</p></li>)}</ul>
            <p className="muted small">Game rules: knee bend earns 0–35 points from 170° to 125°; shoulder–hip separation earns 0–35 from 5° to 45°; finish height earns 0–30 from 0.25 torso lengths below the shoulder to 0.75 above. These are not validated technique targets. Camera angle and tracking affect the result.</p>
          </details>}
        </section>
        <details className="result-details measurement-details"><summary>Measurements & contact</summary>
          <div className="panels">
            <div className="panel"><h2>Paused / current frame</h2>{current ? <dl>{[
              ['Elbow angle', fmt(current.elbowAngle, 0, '°')], ['Knee angle', fmt(current.kneeAngle, 0, '°')],
              ['Wrist height', fmt(current.wristAboveShoulder, 2, ' torsos')], ['Body turn', fmt(current.shoulderHipSeparation, 0, '°')],
              ['Wrist speed', fmt(current.wristSpeedMph, 0, ' mph')],
            ].map(([label, value]) => <div className="metric-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : <p className="muted small">Pause within the analyzed swing to inspect a frame.</p>}</div>
            <div className="panel"><h2>Whole swing</h2>{summary && <dl>{[
              ['Player found', `${summary.framesWithPlayer} / ${summary.totalFrames} frames`], ['Analyzed at', `${fps} fps`],
              ['Highest wrist', fmt(summary.highestWrist, 2, ' torsos')], ['Max body turn', fmt(summary.maxSeparation, 0, '°')],
            ].map(([label, value]) => <div className="metric-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}{summary?.armCoverageLow && <p className="warning small">The hitting arm was not reliably tracked in some frames. Measurements may be off.</p>}</div>
          </div>
          {summary?.motion && <>
            <p className="muted small">Path: {PATH_LABELS[summary.motion.pathType] ?? 'unavailable'}. Measured around {summary.motion.contactIsManual ? 'the contact frame you set' : 'the estimated speed peak'}. Pause where the ball is hit to set contact.</p>
            <div className="contact-buttons"><button className="secondary" onClick={() => jumpTo(summary.motion.contactIndex)}>Jump to {summary.motion.contactIsManual ? 'contact' : 'speed peak'}</button><button className="secondary" onClick={() => setContactIndex(currentIndex())}>Use this frame as contact</button>{summary.motion.contactIsManual && <button className="secondary" onClick={() => setContactIndex(null)}>Reset contact</button>}</div>
          </>}
        </details>
      </div>}
    </section>
  )
}
