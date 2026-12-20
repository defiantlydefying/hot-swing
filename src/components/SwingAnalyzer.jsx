import { useEffect, useRef, useState } from 'react'
import { DrawingUtils, PoseLandmarker } from '@mediapipe/tasks-vision'
import { analyzeVideo, MAX_ANALYSIS_FPS } from '../pose/analyzeVideo'
import { detectFrameRate } from '../pose/frameRate'
import { frameMetrics, sideJoints } from '../analysis/angles'
import { swingSummary } from '../analysis/scoring'

// Clips up to this long are analyzed whole. Longer ones are analyzed in a
// range the player picks, because analysis takes time for every frame.
const MAX_RANGE_SECONDS = 30
// How much is analyzed after "Start here" on a long clip.
const DEFAULT_RANGE_SECONDS = 10
const MIN_BOX_PX = 20
// How many past frames of the wrist's path to draw.
const TRAIL_FRAMES = 10

const PATH_LABELS = { topspin: 'low to high (topspin)', flat: 'flat', slice: 'high to low (slice)' }

// How many times slower than real life the clip plays.
const CLIP_SPEEDS = [
  { value: 1, label: 'Normal' },
  { value: 2, label: 'Slow-mo ½' },
  { value: 4, label: 'Slow-mo ¼' },
  { value: 8, label: 'Slow-mo ⅛' },
]

const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`

const fmt = (v, digits, unit = '') => (v === null || v === undefined ? '–' : `${v.toFixed(digits)}${unit}`)

export default function SwingAnalyzer() {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const framesRef = useRef(null)
  const dragStartRef = useRef(null)

  const [videoUrl, setVideoUrl] = useState(null)
  const [handedness, setHandedness] = useState('right')
  const [status, setStatus] = useState('idle') // idle | analyzing | done | error
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState(null)
  const [current, setCurrent] = useState(null)
  const [summary, setSummary] = useState(null)
  // The area around the player, in video pixels: { x, y, w, h }.
  const [box, setBox] = useState(null)
  const [selecting, setSelecting] = useState(false)
  // Frames per second the clip was analyzed at.
  const [fps, setFps] = useState(null)
  const [slowMotion, setSlowMotion] = useState(1)
  // A contact frame chosen by hand, or null to use the automatic one.
  const [contactIndex, setContactIndex] = useState(null)
  // The part of the clip to analyze, in seconds: { start, end }.
  const [range, setRange] = useState(null)
  // The range that was actually analyzed (frames start at range.start).
  const [analyzedRange, setAnalyzedRange] = useState(null)
  // Which detected swing the panels describe.
  const [swingIndex, setSwingIndex] = useState(0)
  const [duration, setDuration] = useState(0)

  function onFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (videoUrl) URL.revokeObjectURL(videoUrl)
    framesRef.current = null
    setSummary(null)
    setCurrent(null)
    setError(null)
    setBox(null)
    setContactIndex(null)
    setSwingIndex(0)
    setRange(null)
    setSelecting(false)
    setStatus('idle')
    setVideoUrl(URL.createObjectURL(file))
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
    const video = videoRef.current
    video.pause()
    setSelecting(false)
    setStatus('analyzing')
    setProgress(0)
    setError(null)
    setContactIndex(null)
    setSwingIndex(0)
    try {
      const videoFps = await detectFrameRate(video)
      const analysisFps = videoFps > MAX_ANALYSIS_FPS ? videoFps / 2 : videoFps
      framesRef.current = await analyzeVideo(video, box, analysisFps, range, setProgress)
      setAnalyzedRange(range)
      setFps(analysisFps)
      setStatus('done')
    } catch (err) {
      console.error(err)
      setError('Pose analysis failed. Check the console for details.')
      setStatus('error')
    }
  }

  function startRedraw() {
    framesRef.current = null
    setSummary(null)
    setCurrent(null)
    setBox(null)
    setContactIndex(null)
    setSelecting(true)
    setStatus('idle')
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
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const lineWidth = Math.max(2, canvas.width / 400)

    const frames = framesRef.current
    if (!frames) {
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

    const index = currentIndex()
    if (index === -1) {
      setCurrent(null)
      return
    }
    const frame = frames[index]

    // The tracked area, drawn faintly.
    if (frame?.crop) {
      ctx.strokeStyle = 'rgba(200, 245, 96, 0.35)'
      ctx.lineWidth = lineWidth
      ctx.strokeRect(frame.crop.x, frame.crop.y, frame.crop.w, frame.crop.h)
    }

    // The hitting wrist's recent path, fading out the further back it goes.
    const { wrist } = sideJoints(handedness)
    const trail = frames
      .slice(Math.max(0, index - TRAIL_FRAMES), index + 1)
      .map((f) => f.landmarks?.[wrist])
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1]
      const b = trail[i]
      if (!a || !b) continue
      ctx.strokeStyle = `rgba(255, 120, 60, ${i / trail.length})`
      ctx.lineWidth = lineWidth * 1.5
      ctx.beginPath()
      ctx.moveTo(a.x * canvas.width, a.y * canvas.height)
      ctx.lineTo(b.x * canvas.width, b.y * canvas.height)
      ctx.stroke()
    }

    if (!frame?.landmarks) {
      setCurrent(null)
      return
    }

    const drawing = new DrawingUtils(ctx)
    drawing.drawConnectors(frame.landmarks, PoseLandmarker.POSE_CONNECTIONS, {
      color: '#c8f560',
      lineWidth,
    })
    drawing.drawLandmarks(frame.landmarks, { color: '#ffffff', radius: lineWidth })
    const speed = summary?.motion?.speeds[index]
    setCurrent({ ...frameMetrics(frame, handedness), wristSpeedMph: speed ?? null })
  }

  // The analyzed frame the video is showing right now, or -1 if the video
  // is outside the analyzed range.
  function currentIndex() {
    const video = videoRef.current
    const frames = framesRef.current
    if (!video || !frames || !fps || !analyzedRange) return -1
    const index = Math.floor((video.currentTime - analyzedRange.start) * fps)
    return index >= 0 && index < frames.length ? index : -1
  }

  function chooseSwing(k) {
    setSwingIndex(k)
    setContactIndex(null)
    const swing = summary?.swings[k]
    if (swing) jumpTo(swing.peakIndex)
  }

  function jumpTo(index) {
    const video = videoRef.current
    const frames = framesRef.current
    if (!video || !frames?.[index]) return
    video.pause()
    video.currentTime = frames[index].time
  }

  // Redraw while the video plays, and when it is paused or scrubbed.
  useEffect(() => {
    const video = videoRef.current
    if (!video || status === 'analyzing') return
    let rafId
    const loop = () => {
      draw()
      if (!video.paused && !video.ended) rafId = requestAnimationFrame(loop)
    }
    const onPlay = () => (rafId = requestAnimationFrame(loop))
    video.addEventListener('play', onPlay)
    video.addEventListener('seeked', draw)
    draw()
    return () => {
      cancelAnimationFrame(rafId)
      video.removeEventListener('play', onPlay)
      video.removeEventListener('seeked', draw)
    }
  })

  // Recompute the summary when the analysis or any setting changes.
  useEffect(() => {
    if (status === 'done' && framesRef.current && fps) {
      setSummary(
        swingSummary(framesRef.current, handedness, fps, { slowMotion, contactIndex, swingIndex }),
      )
    }
  }, [status, handedness, fps, slowMotion, contactIndex, swingIndex])

  let hint = null
  if (videoUrl && status !== 'analyzing') {
    if (selecting) hint = 'Drag a box around the player, with room for the racket arm.'
    else if (!box && status === 'idle')
      hint = 'If the player is small in the frame (filmed from far away), draw a box around them first.'
  }

  return (
    <section className="analyzer">
      <div className="controls">
        <label className="file">
          <input type="file" accept="video/*" onChange={onFile} />
          <span>{videoUrl ? 'Choose another clip' : 'Choose a swing clip'}</span>
        </label>

        <label>
          Hitting hand{' '}
          <select value={handedness} onChange={(e) => setHandedness(e.target.value)}>
            <option value="right">Right</option>
            <option value="left">Left</option>
          </select>
        </label>

        <label>
          Clip speed{' '}
          <select value={slowMotion} onChange={(e) => setSlowMotion(Number(e.target.value))}>
            {CLIP_SPEEDS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>

        {videoUrl && !selecting && status !== 'analyzing' && (
          <button className="secondary" onClick={startRedraw}>
            {box ? 'Redraw player box' : 'Draw player box'}
          </button>
        )}
        {selecting && (
          <button className="secondary" onClick={() => setSelecting(false)}>
            Cancel
          </button>
        )}

        <button onClick={onAnalyze} disabled={!videoUrl || status === 'analyzing'}>
          {status === 'analyzing' ? `Analyzing… ${Math.round(progress * 100)}%` : 'Analyze swing'}
        </button>
      </div>

      {videoUrl && range && !selecting && status !== 'analyzing' && (
        <div className="range">
          <span>
            Analyze {clock(range.start)} – {clock(range.end)} ({(range.end - range.start).toFixed(1)}{' '}
            s)
          </span>
          <button className="secondary" onClick={startHere}>
            Start here
          </button>
          <button className="secondary" onClick={endHere}>
            End here
          </button>
        </div>
      )}
      {videoUrl && duration > MAX_RANGE_SECONDS && status === 'idle' && !selecting && (
        <p className="muted">
          This clip is long, so only part of it is analyzed. Pause just before the swing and tap
          Start here to analyze the next {DEFAULT_RANGE_SECONDS} seconds.
        </p>
      )}
      {hint && <p className="muted">{hint}</p>}
      {error && <p className="error">{error}</p>}

      {videoUrl && (
        <div className="stage">
          <video
            ref={videoRef}
            src={videoUrl}
            controls={!selecting}
            muted
            playsInline
            preload="auto"
            onLoadedMetadata={onLoadedMetadata}
          />
          <canvas
            ref={canvasRef}
            className={selecting ? 'selecting' : ''}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          />
        </div>
      )}

      {status === 'done' && (
        <div className="panels">
          <div className="panel">
            <h2>This frame</h2>
            {current ? (
              <dl>
                <dt>Elbow angle</dt>
                <dd>{fmt(current.elbowAngle, 0, '°')}</dd>
                <dt>Knee angle</dt>
                <dd>{fmt(current.kneeAngle, 0, '°')}</dd>
                <dt>Wrist above shoulder</dt>
                <dd>{fmt(current.wristAboveShoulder, 2, ' torsos')}</dd>
                <dt>Shoulder–hip separation</dt>
                <dd>{fmt(current.shoulderHipSeparation, 0, '°')}</dd>
                <dt>Wrist speed</dt>
                <dd>{fmt(current.wristSpeedMph, 0, ' mph')}</dd>
              </dl>
            ) : (
              <p className="muted">No player found in this frame.</p>
            )}
          </div>

          <div className="panel">
            <h2>{summary?.swings.length > 1 ? `Swing ${summary.swingIndex + 1}` : 'Whole swing'}</h2>
            {summary?.swings.length > 1 && (
              <div className="swing-chips">
                {summary.swings.map((sw, k) => (
                  <button
                    key={sw.peakIndex}
                    className={k === summary.swingIndex ? '' : 'secondary'}
                    onClick={() => chooseSwing(k)}
                  >
                    Swing {k + 1} · {clock(sw.peakTime)}
                  </button>
                ))}
              </div>
            )}
            {summary?.armCoverageLow && (
              <p className="warning">
                Your hitting arm is hidden or out of frame in{' '}
                {Math.round((1 - summary.armCoverage) * 100)}% of frames, so these numbers may
                be off.
              </p>
            )}
            {summary?.motion && (
              <>
                <div className="headline">
                  <div>
                    <span className="big">{summary.motion.wristSpeedMph.toFixed(0)}</span> mph
                    <div className="muted">swing speed (wrist)</div>
                  </div>
                  <div>
                    <span className="big">
                      {summary.motion.pathAngle > 0 ? '+' : ''}
                      {fmt(summary.motion.pathAngle, 0, '°')}
                    </span>
                    <div className="muted">
                      {PATH_LABELS[summary.motion.pathType] ?? 'swing path'}
                    </div>
                  </div>
                </div>
                <p className="muted small">
                  Swing path is measured around{' '}
                  {summary.motion.contactIsManual ? 'the contact frame you set' : 'the fastest moment'}
                  . If that is not where the ball is hit, pause on the contact frame and set it.
                </p>
                <div className="contact-buttons">
                  <button className="secondary" onClick={() => jumpTo(summary.motion.fastestIndex)}>
                    Jump to fastest moment
                  </button>
                  <button className="secondary" onClick={() => setContactIndex(currentIndex())}>
                    Set contact to this frame
                  </button>
                  {summary.motion.contactIsManual && (
                    <>
                      <button
                        className="secondary"
                        onClick={() => jumpTo(summary.motion.contactIndex)}
                      >
                        Jump to contact
                      </button>
                      <button className="secondary" onClick={() => setContactIndex(null)}>
                        Reset contact
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
            {summary ? (
              <dl>
                <dt>Player found in</dt>
                <dd>
                  {summary.framesWithPlayer} / {summary.totalFrames} frames
                </dd>
                <dt>Analyzed at</dt>
                <dd>{fps} fps</dd>
                <dt>Deepest knee bend</dt>
                <dd>{fmt(summary.lowestKneeAngle, 0, '°')}</dd>
                <dt>Highest wrist</dt>
                <dd>{fmt(summary.highestWrist, 2, ' torsos')}</dd>
                <dt>Max shoulder–hip separation</dt>
                <dd>{fmt(summary.maxSeparation, 0, '°')}</dd>
              </dl>
            ) : (
              <p className="muted">
                No player found in this clip. Try drawing the player box a little bigger.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
