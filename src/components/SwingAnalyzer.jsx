import { useEffect, useMemo, useRef, useState } from 'react'
import { DrawingUtils, PoseLandmarker } from '@mediapipe/tasks-vision'
import { MAX_ANALYSIS_FPS } from '../pose/analyzeVideo'
import { analyzeSwings } from '../pose/analyzeSwings'
import { detectFrameRateOfUrl } from '../pose/frameRate'
import { getPoseLandmarker } from '../pose/poseLandmarker'
import { frameMetrics, sideJoints } from '../analysis/angles'
import { sessionScore, styleScore, swingSummary } from '../analysis/scoring'
import { drawArcadeOverlay } from './arcadeOverlay'
import { drawMotionTrail } from './motionTrail'
import { createAnalyzedPlayback, EMPTY_REPLAY } from './analyzedPlayback'
import { duelEntry, entryProblem, lastTaskSwing } from '../social/duels'
import { TaskChips } from '../social/ui'
import { useFeedback } from '../mobile/feedbackContext'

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

const PATH_LABELS = { topspin: 'Topspin', flat: 'Flat', slice: 'Slice' }
// 'Forehand', 'Backhand slice' and so on, or null when the side is unknown.
const strokeName = (stroke) => stroke?.side
  ? `${stroke.side === 'forehand' ? 'Forehand' : 'Backhand'}${stroke.slice ? ' slice' : ''}`
  : null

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

const fmt = (v, digits, unit = '') => (v === null || v === undefined ? '–' : `${(+v.toFixed(digits) || 0).toFixed(digits)}${unit}`)

// How much of the wrist's path around contact goes into a shared swing's
// thumbnail, in real-time seconds on each side.
const SHARE_TRAIL_SECONDS = 0.35

// duel: { task, rival } when this clip answers a duel; onDuelEntry(entry)
// enters it and returns null, or returns why it can't be entered.
export default function SwingAnalyzer({ onShare = null, duel = null, onDuelEntry = null, onSession = null, active = true }) {
  const { playSound } = useFeedback()
  const announcedRun = useRef(null)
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
  // The range the current results came from, so the replay can play all of it.
  const [analyzedRange, setAnalyzedRange] = useState(null)
  const [caption, setCaption] = useState('')
  // The overall score pops up when the finished replay ends; once closed it
  // stays below the replay. overallOpen also opens it on request.
  const [overallSeen, setOverallSeen] = useState(false)
  const [overallOpen, setOverallOpen] = useState(false)
  // A file is being dragged over the drop zone.
  const [dragging, setDragging] = useState(false)
  const [sessionRun, setSessionRun] = useState(null)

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
  // The overall score for the whole clip; each swing's own score is on the replay.
  const session = useMemo(() => sessionScore(scores, summaries), [scores, summaries])
  // Feedback for the overall focus, from the scored swing weakest in that part.
  const focusFeedback = useMemo(() => {
    if (!session.focus) return null
    let weakest = null
    for (const score of scores) {
      if (!Number.isFinite(score?.total)) continue
      const part = score.parts.find((item) => item.id === session.focus.id)
      if (part?.points !== null && (!weakest || part.points < weakest.points)) weakest = part
    }
    return weakest?.feedback ?? null
  }, [scores, session])
  const firstReason = scores.find((score) => score?.reason)?.reason ?? null
  // The duel task, checked against the swings found so far.
  const entry = useMemo(
    () => duel && fps && swings.length
      ? duelEntry(duel.task, { swings, summaries, scores, skipped: session.skipped, handedness, fps, slowMotion })
      : null,
    [duel, fps, swings, summaries, scores, session, handedness, slowMotion],
  )
  const [duelProblem, setDuelProblem] = useState(null)

  function onFile(e) {
    const file = e.target.files?.[0]
    // Clear the input so choosing the same file again still loads it.
    e.target.value = ''
    if (file) loadFile(file)
  }

  function onDrop(e) {
    e.preventDefault()
    setDragging(false)
    const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('video/'))
    if (file) loadFile(file)
  }

  function loadFile(file) {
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
    setAnalyzedRange(null)
    setOverallSeen(false)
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
    setSessionRun({ id: crypto.randomUUID(), at: Date.now() })
    playbackRef.current?.reset()
    videoRef.current.pause()
    abortRef.current?.abort()
    const abort = new AbortController()
    abortRef.current = abort
    setSelecting(false)
    setStatus('analyzing')
    setDuelProblem(null)
    setProgress(null)
    setSwings([])
    setError(null)
    setContactIndex(null)
    setSwingIndex(0)
    // Swings finished so far, to report if analysis stops partway.
    let done = 0
    const kept = []
    let lastProgressTime = 0
    let lastProgressStage = ''
    try {
      const videoFps = await fpsPromiseRef.current
      abort.signal.throwIfAborted()
      const analysisFps = videoFps / Math.ceil(videoFps / MAX_ANALYSIS_FPS)
      setFps(analysisFps)
      setAnalyzedRange(range ?? { start: 0, end: videoRef.current.duration })
      setOverallSeen(false)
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
          if (abort.signal.aborted || !swing.frames.some((frame) => frame.landmarks && frame.worldLandmarks)) return
          kept.push(swing)
          done++
          setSwings([...kept])
          // A duel counts only the task's strokes, so analysis stops once
          // they are all found, and the replay ends after the last of them.
          const last = duel ? lastTaskSwing(duel.task, kept, { handedness, fps: analysisFps, slowMotion }) : null
          if (last !== null) {
            setSwings(kept.slice(0, last + 1))
            setAnalyzedRange((prev) => prev && { ...prev, end: Math.min(prev.end, kept[last].end) })
            setProgress(null)
            setStatus('done')
            abort.abort()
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
      setError(done
        ? `Analysis stopped early, after ${done} swing${done === 1 ? '' : 's'}, so only ${done === 1 ? 'that one is' : 'those are'} shown. Analyze again to get the rest; if it keeps stopping, close other tabs that use the graphics card.`
        : 'Pose analysis failed. Analyze again; if it keeps failing, close other tabs that use the graphics card.')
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
      // Between swings the replay keeps playing: show the plain video.
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height)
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
      racketTip: summaries[here.swing]?.racket?.tips?.[index] ?? null,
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
    if (active) getPoseLandmarker().catch(() => {})
  }, [active])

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


  // How many swings analysis found in the clip, once it knows.
  const clipSwings = Number.isFinite(progress?.swings) ? progress.swings : null
  useEffect(() => {
    // After a failure, the replay ends with the last swing that was finished.
    const lastEnd = swings.length ? Math.max(...swings.map((s) => s.end)) : null
    playbackRef.current?.update(swings, {
      active,
      analyzing: status === 'analyzing',
      complete: status === 'done' || status === 'error',
      range: status === 'error' && analyzedRange && lastEnd !== null ? { ...analyzedRange, end: Math.min(analyzedRange.end, lastEnd) } : analyzedRange,
      // The replay starts after up to four swings: fewer when the clip has
      // fewer, or when a duel's task needs fewer.
      total: clipSwings,
      startAfter: duel?.task.length,
    })
  }, [swings, status, videoUrl, analyzedRange, clipSwings, duel, active])

  useEffect(() => {
    if (status !== 'done' || !sessionRun || !session.swings || !onSession) return
    onSession({
      ...sessionRun, fileName, swings: session.swings, scored: session.scored,
      score: session.total, racketSpeed: session.racketSpeed.top,
      handSpeed: session.wristSpeed.top, consistency: session.consistency,
      focus: session.focus?.label ?? null, feedback: focusFeedback,
    })
  }, [status, sessionRun, session, fileName, focusFeedback, onSession])

  const finished = status === 'done' && swings.length > 0
  useEffect(() => {
    if (!finished || !sessionRun || announcedRun.current === sessionRun.id) return
    announcedRun.current = sessionRun.id
    void playSound('ready')
  }, [finished, sessionRun, playSound])
  const hasResults = playback.ready && swings.length > 0

  function previewFrame(time) {
    playbackRef.current?.reset()
    setSwings([])
    setCurrent(null)
    setStatus('idle')
    setPreviewTime(time)
    videoRef.current.currentTime = time
  }

  // Build a feed post from this session: the overall numbers, plus the best
  // swing's pose at contact and the wrist's path around it for a thumbnail.
  function sharePost() {
    const index = session.best?.index ?? 0
    const swing = swings[index]
    const summary = summaries[index]
    const frames = swing.frames
    let contact = summary?.motion?.contactIndex ?? Math.floor(frames.length / 2)
    // Use the nearest frame where the player was found.
    for (let d = 0; d < frames.length; d++) {
      if (frames[contact + d]?.landmarks) { contact += d; break }
      if (frames[contact - d]?.landmarks) { contact -= d; break }
    }
    const { wrist } = sideJoints(handedness)
    const reach = SHARE_TRAIL_SECONDS * slowMotion
    const at = frames[contact]
    const trail = frames
      .filter((f) => Math.abs(f.time - at.time) <= reach && f.landmarks?.[wrist])
      .map((f) => ({ x: f.landmarks[wrist].x, y: f.landmarks[wrist].y }))
    const video = videoRef.current
    const round = (v) => (Number.isFinite(v) ? Math.round(v) : null)
    const racket = session.racketSpeed.top
    onShare({
      score: session.total,
      swings: swings.length,
      caption: caption.trim(),
      stats: {
        speed: round(racket ?? session.wristSpeed.top),
        speedKind: racket !== null ? 'racket' : 'hand',
        path: round(summary?.motion?.pathAngle),
        turn: round(summary?.technique?.turnSpeed),
      },
      pose: {
        landmarks: at.landmarks.map(({ x, y }) => ({ x, y })),
        trail,
        aspect: video.videoWidth / video.videoHeight,
      },
    })
    setCaption('')
  }

  const finishedReplay = finished && playback.mode === 'ended'
  const showOverall = hasResults && (overallOpen || (finishedReplay && !overallSeen))
  function closeOverall() {
    setOverallOpen(false)
    setOverallSeen(true)
  }

  // The overall score for the clip: shown in the popup, then below the replay.
  function overallCard() {
    return <section className="panel style-score">
      <div className="result-heading"><h2>Overall style <span className="muted small">· experimental</span></h2><div><span className="score-total">{session.total ?? '–'}</span><span className="muted"> / 100</span></div></div>
      <p className="muted small session-line">{session.scored} of {session.swings} swing{session.swings === 1 ? '' : 's'} scored{status === 'analyzing' ? ' so far' : ''}{session.best && session.swings > 1 ? ` · best: swing ${session.best.index + 1} (${session.best.total})` : ''}{session.rough ? ` · ${session.rough} rough` : ''}</p>
      {session.total === null && <p className="warning">{firstReason ?? 'No swing could be scored yet.'}</p>}
      {session.skipped.length > 0 && <p className="muted small">Left out: {session.skipped.map((i) => `swing ${i + 1}`).join(', ')}. {session.skipped.length === 1 ? 'It looked' : 'They looked'} like footwork or a recovery move, not a full stroke.</p>}
      {session.focus && <p className="small"><strong>Work on next: {session.focus.label}.</strong> {focusFeedback}</p>}
      {swings.length > 1 && <div className="swing-bars" role="group" aria-label="Score for each swing">
        {session.perSwing.map((total, index) => <button key={swings[index].start} type="button" className={`swing-bar ${index === swingIndex ? 'active' : ''} ${total === null ? 'unscored' : ''} ${session.skipped.includes(index) ? 'skipped' : ''}`} onClick={() => { closeOverall(); chooseSwing(index) }} aria-label={`Swing ${index + 1}: ${session.skipped.includes(index) ? 'not a full stroke' : total ?? 'not scored'}`} title={`Swing ${index + 1}: ${session.skipped.includes(index) ? 'not a full stroke' : total ?? 'not scored'}`}>
          <span className="bar" style={{ height: `${total === null ? 8 : Math.max(8, total)}%` }} />
          <span className="bar-label">{index + 1}</span>
        </button>)}
      </div>}
      <dl className="swing-stats">
        {session.racketSpeed.top !== null ? <>
          <div><dt>Est. avg racket speed</dt><dd>{fmt(session.racketSpeed.average, 0, ' mph')}</dd></div>
          <div><dt>Est. top racket speed</dt><dd>{fmt(session.racketSpeed.top, 0, ' mph')}</dd></div>
        </> : <>
          <div><dt>Avg hand speed</dt><dd>{fmt(session.wristSpeed.average, 0, ' mph')}</dd></div>
          <div><dt>Top hand speed</dt><dd>{fmt(session.wristSpeed.top, 0, ' mph')}</dd></div>
        </>}
        <div><dt>Consistency</dt><dd>{session.consistency === null ? '–' : `${session.consistency} / 100`}</dd></div>
      </dl>
      {session.parts.length > 0 && <details className="result-details"><summary>Score breakdown (average)</summary>
        <ul className="score-parts">{session.parts.map((part) => <li key={part.id}><div className="score-part-heading"><strong>{part.label}</strong><span>{part.points ?? '–'} / {part.max}</span></div>{part.points !== null && <meter min="0" max={part.max} value={part.points} aria-label={part.label} />}</li>)}</ul>
        <p className="muted small">How it is scored: body turn earns 0–30 points from 200°/s to 750°/s of shoulder rotation toward the shot; leg drive 0–25 from 100°/s to 400°/s of knee straightening; swing path 0–25, full points for a hand rising 15–40° through contact (or, on a slice, dropping 10–35°); contact in front 0–20, from 0.3 to 1 torso length of reach ahead of the hips. These measures are linked to better strokes in research, but the targets are this game's, not validated coaching standards. Racket speed is the sweet spot's speed, estimated from the racket the detector finds in the hitting zone; it is measured in the image, so it reads best from a side view. Footwork and recovery moves are left out. Consistency compares your strokes' path and turn speed. A rough score was measured from partial tracking.</p>
      </details>}
      {duel && status === 'done' && <div className="share-row">
        <span className="muted small">{entry && !entryProblem(entry, duel.earlier) ? `Task done. Your duel score: ${entry.stats.score}.` : 'This clip doesn’t complete the duel task.'}</span>
        <button type="button" data-sound="confirm" disabled={!entry || Boolean(entryProblem(entry, duel.earlier))} onClick={() => { closeOverall(); setDuelProblem(onDuelEntry?.(entry) ?? null) }}>Enter duel</button>
      </div>}
      {onShare && !duel && <div className="share-row">
        <input type="text" maxLength={120} placeholder="Add a caption (optional)" value={caption} onChange={(e) => setCaption(e.target.value)} aria-label="Caption" />
        <button type="button" data-sound="confirm" disabled={status === 'analyzing' || session.total === null} onClick={() => { closeOverall(); sharePost() }}>Post to feed</button>
        {status === 'analyzing' && <span className="muted small">Available when analysis finishes</span>}
      </div>}
    </section>
  }

  // What the replay is waiting for. It starts after a few swings are ready
  // (or all of them, in a clip with fewer); the count is known once the
  // first pass has found the swings.
  function replayGateText() {
    const found = progress?.swings
    if (!Number.isFinite(found)) {
      // Short clips are analyzed in one pass, so the count comes at the end.
      return progress?.step === 'analyzing' ? 'Preparing replay · analyzing your clip' : 'Preparing replay · finding your swings'
    }
    const target = playback.bufferTarget
    return `Preparing smooth replay · ${playback.count} / ${target} swing${target === 1 ? '' : 's'} ready`
  }

  // While the replay waits for analysis to get ahead again.
  function bufferText() {
    const target = playback.bufferTarget
    return `Building a smoother replay · ${Math.min(playback.buffered, target)} / ${target} swing${target === 1 ? '' : 's'} ready`
  }

  // The duel task and how much of it this clip shows.
  function duelBanner() {
    const steps = entry?.steps ?? duel.task.map(() => null)
    const found = steps.filter((step) => step !== null).length
    const problem = duelProblem ?? (status === 'done' && entry ? entryProblem(entry, duel.earlier) : null)
    return <section className="panel duel-banner" aria-label="Duel task">
      <div>
        <p className="eyebrow mono">duel vs {duel.rival} · the task</p>
        <TaskChips task={duel.task} done={steps.map((step) => step !== null)} />
        <p className="muted small">
          {status === 'idle' || !entry
            ? 'Film these strokes in this order in a fresh clip, then analyze it.'
            : steps.map((step, i) => step === null ? null : `${i + 1}: swing ${step + 1}`).filter(Boolean).join(' · ') || 'None of the task’s strokes found yet.'}
          {status === 'analyzing' && entry ? ` · ${found} of ${duel.task.length} found so far` : ''}
        </p>
        {problem && <p className="warning small">{problem}</p>}
      </div>
      {status === 'done' && <button type="button" data-sound="confirm" disabled={!entry || Boolean(entryProblem(entry, duel.earlier))} onClick={() => setDuelProblem(onDuelEntry?.(entry) ?? null)}>Enter duel</button>}
    </section>
  }

  // The live panel beside the replay, for the swing that is playing.
  function swingPanel() {
    const score = scores[swingIndex] ?? null
    const motion = summary?.motion
    const rows = (items) => <dl>{items.map(([label, value]) => <div className="metric-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    return <aside className="swing-panel panel" aria-label={`Swing ${swingIndex + 1} analysis`}>
      <div className="swing-panel-head">
        <button type="button" className="secondary step" disabled={swingIndex === 0} onClick={() => chooseSwing(swingIndex - 1)} aria-label="Previous swing">‹</button>
        <div>
          <p className="eyebrow mono">swing {String(swingIndex + 1).padStart(2, '0')} / {String(swings.length).padStart(2, '0')}</p>
          <p className="muted small mono">{clock(swings[swingIndex]?.peakTime ?? swings[swingIndex]?.start ?? 0)}{strokeName(summary?.stroke) && ` · ${strokeName(summary.stroke)}`}</p>
        </div>
        <button type="button" className="secondary step" disabled={swingIndex >= swings.length - 1} onClick={() => chooseSwing(swingIndex + 1)} aria-label="Next swing">›</button>
      </div>
      <div className="swing-panel-score">
        <span className={`score-total ${score?.confidence === 'low' ? 'rough' : ''}`}>{score?.total ?? '–'}</span>
        <span className="muted">/ 100</span>
        {score?.confidence === 'low' && <span className="rough-tag mono" title="Scored from partial tracking">rough</span>}
      </div>
      {score?.total === null && score?.reason && <p className="warning small">{score.reason}</p>}
      {score?.note && <p className="muted small">{score.note}</p>}
      {session.skipped.includes(swingIndex) && <p className="warning small">This looks like footwork or a recovery move, not a full stroke, so it is left out of your overall score.</p>}
      {score && <ul className="score-parts compact">{score.parts.map((part) => <li key={part.id}><div className="score-part-heading"><span>{part.label}</span><span className="mono">{part.points ?? '–'} / {part.max}</span></div><meter min="0" max={part.max} value={part.points ?? 0} aria-label={part.label} /></li>)}</ul>}
      {score?.focus && <p className="small muted">{score.focus.feedback}</p>}

      <h3 className="mono">This frame</h3>
      {current ? rows([
        ['Elbow angle', fmt(current.elbowAngle, 0, '°')], ['Knee angle', fmt(current.kneeAngle, 0, '°')],
        ['Hand height', fmt(current.wristAboveShoulder, 2, ' torsos')], ['Shoulder–hip twist', fmt(current.shoulderHipSeparation === null ? null : Math.abs(current.shoulderHipSeparation), 0, '°')],
        ['Hand speed', fmt(current.wristSpeedMph, 0, ' mph')],
      ]) : <p className="muted small">{playback.mode === 'ended'
        ? 'Replay finished. Pick a swing to review it.'
        : status === 'analyzing' || swings.some((s) => s.start > (videoRef.current?.currentTime ?? 0))
          ? 'Between swings. The next one is coming up.'
          : 'No more swings after this point.'}</p>}

      <h3 className="mono">Whole swing</h3>
      {summary && rows([
        ['Body turn', summary.metricCoverage?.turn >= 0.5 ? fmt(summary.technique?.turnSpeed, 0, '°/s') : 'out of view'],
        ['Leg drive', summary.metricCoverage?.legs >= 0.5 ? fmt(summary.technique?.legDrive, 0, '°/s') : 'out of view'],
        ['Contact', summary.technique?.contactFront === null || summary.technique?.contactFront === undefined ? '–' : `${summary.technique.contactFront >= 0 ? 'in front' : 'behind'} · ${Math.abs(summary.technique.contactFront).toFixed(2)} torsos`],
        ['Est. racket speed', summary.racket?.speedMph ? fmt(summary.racket.speedMph, 0, ' mph') : 'not tracked'],
        ['Peak hand speed', fmt(motion?.wristSpeedMph, 0, ' mph')],
        ['Swing path', PATH_LABELS[motion?.pathType] ?? '–'], ['Player found', `${summary.framesWithPlayer} / ${summary.totalFrames} frames at ${fps} fps`],
      ])}
      {summary?.armCoverageLow && <p className="warning small">The hitting arm was hidden in some frames, so these numbers may be off.</p>}
      {motion && <details className="result-details"><summary>Contact frame</summary>
        <p className="muted small">Measured around {motion.contactIsManual ? 'the contact frame you set' : 'the estimated speed peak'}. Pause where the ball is hit to set contact.</p>
        <div className="contact-buttons"><button className="secondary" onClick={() => jumpTo(motion.contactIndex)}>Jump to {motion.contactIsManual ? 'contact' : 'speed peak'}</button><button className="secondary" onClick={() => setContactIndex(currentIndex())}>Use this frame as contact</button>{motion.contactIsManual && <button className="secondary" onClick={() => setContactIndex(null)}>Reset contact</button>}</div>
      </details>}
      {finished && <button type="button" className="overall-button" onClick={() => setOverallOpen(true)}>See overall score{session.total !== null ? ` · ${session.total}` : ''}</button>}
    </aside>
  }

  function cancelAnalysis() {
    playbackRef.current?.pause()
    abortRef.current?.abort()
    setStatus(swings.length ? 'done' : 'idle')
    setProgress(null)
  }

  return (
    <section className={`analyzer ${finished ? 'is-complete' : ''}`}>
      {!videoUrl && (
        <label
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <input type="file" accept="video/*" onChange={onFile} />
          <svg className="drop-ball" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="28" />
            <path d="M10 18c10 4 14 12 14 14s-4 10-14 14M54 18c-10 4-14 12-14 14s4 10 14 14" />
          </svg>
          <svg className="upload-court" viewBox="0 0 260 150" aria-hidden="true">
            <path className="court-floor" d="M40 122 77 30h106l37 92ZM59 76h142M89 30l-18 92m100-92 18 92M130 76v46" />
            <path className="court-trail-shadow" d="M66 112c46 27 94-5 117-61" />
            <path className="court-trail" d="M66 112c46 27 94-5 117-61" />
            <circle className="court-ball" cx="183" cy="51" r="7" />
            <path className="court-mark" d="M170 40v-6h6m14 33h6v-6" />
          </svg>
          <strong>Choose a swing clip</strong>
          <span className="muted">MP4 or MOV · your video stays on this device</span>
          <span className="button">Choose clip</span>
        </label>
      )}
      {!videoUrl && <div className="mobile-capture-tip"><span className="capture-tip-mark" aria-hidden="true">↗</span><div><strong>A clearer view, better feedback.</strong><p>Film from the side with your full body in frame. Use 60 fps when you can.</p></div></div>}
      {videoUrl && <div className="controls primary-actions">
        <label className="file">
          <input type="file" accept="video/*" onChange={onFile} />
          <span>{videoUrl ? 'Change clip' : 'Choose clip'}</span>
        </label>
        <button onClick={status === 'analyzing' ? cancelAnalysis : onAnalyze} disabled={!videoUrl || !duration || selecting}>
          {status === 'analyzing' ? 'Cancel analysis' : finished ? 'Analyze again' : 'Analyze swing'}
        </button>
      </div>}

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
      {duel && duelBanner()}
      {videoUrl && <div className={`replay-layout ${hasResults ? 'with-panel' : ''}`}>
        <div className="replay-column">
        {videoUrl && <div className="stage">
          <video ref={videoRef} src={videoUrl} className={swings.length ? 'replay-source' : ''} muted playsInline preload="auto" disablePictureInPicture disableRemotePlayback tabIndex={-1} onContextMenu={(e) => e.preventDefault()} onLoadedMetadata={onLoadedMetadata} aria-hidden="true" />
          <canvas ref={canvasRef} role="img" aria-label="Annotated swing replay" className={selecting ? 'selecting' : ''} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} />
          {!selecting && !playback.ready && <div className="replay-gate" role="status">{status === 'analyzing' ? replayGateText() : 'Analyze your clip to unlock the replay'}</div>}
          {playback.mode === 'buffering' && <div className="replay-gate" role="status">{bufferText()}</div>}
        </div>}
        {videoUrl && !selecting && <div className="replay-controls">
          <button className="secondary replay-play" disabled={!playback.ready} onClick={() => playbackRef.current?.toggle()}>{playback.wantsPlay ? 'Pause' : 'Play'}</button>
          <input type="range" min="0" max={Math.max(0.01, playback.duration)} step="0.01" value={Math.min(playback.position, playback.duration)} disabled={!playback.ready} onChange={(e) => playbackRef.current?.seek(Number(e.target.value))} aria-label="Analyzed replay position" />
          <span className="muted small">{clock(playback.position)} / {clock(playback.duration)}</span>
        </div>}
        {hasResults && <p className="replay-caption muted small">{playback.count} analyzed swing{playback.count === 1 ? '' : 's'}{status === 'analyzing' ? ' · analyzing more in the background' : ''}</p>}
        </div>
        {hasResults && swingPanel()}
      </div>}

      {showOverall && <div className="overall-popup" role="dialog" aria-modal="true" aria-label="Overall style" onClick={(e) => e.target === e.currentTarget && closeOverall()} onKeyDown={(e) => e.key === 'Escape' && closeOverall()}>
        <div className="overall-popup-card brackets">
          <button type="button" className="secondary popup-close" onClick={closeOverall} aria-label="Close" autoFocus>✕</button>
          <p className="eyebrow mono">replay finished</p>
          {overallCard()}
        </div>
      </div>}
      {hasResults && overallSeen && <div className="results">{overallCard()}</div>}
    </section>
  )
}
