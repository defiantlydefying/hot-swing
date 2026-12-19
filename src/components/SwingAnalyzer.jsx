import { useEffect, useRef, useState } from 'react'
import { DrawingUtils, PoseLandmarker } from '@mediapipe/tasks-vision'
import { analyzeVideo, ANALYSIS_FPS } from '../pose/analyzeVideo'
import { frameMetrics, sideJoints } from '../analysis/angles'
import { swingSummary } from '../analysis/scoring'

const MAX_SECONDS = 15
const MIN_BOX_PX = 20
// How many past frames of the wrist's path to draw.
const TRAIL_FRAMES = 10

const PATH_LABELS = { topspin: 'low to high (topspin)', flat: 'flat', slice: 'high to low (slice)' }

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

  function onFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (videoUrl) URL.revokeObjectURL(videoUrl)
    framesRef.current = null
    setSummary(null)
    setCurrent(null)
    setError(null)
    setBox(null)
    setSelecting(true)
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

  async function onAnalyze() {
    const video = videoRef.current
    if (video.duration > MAX_SECONDS) {
      setError(`Trim the clip to one swing (under ${MAX_SECONDS} seconds) and try again.`)
      return
    }
    video.pause()
    setSelecting(false)
    setStatus('analyzing')
    setProgress(0)
    setError(null)
    try {
      framesRef.current = await analyzeVideo(video, box, setProgress)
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
    const video = videoRef.current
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

    const index = Math.min(frames.length - 1, Math.round(video.currentTime * ANALYSIS_FPS))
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
    setCurrent({ ...frameMetrics(frame.worldLandmarks, handedness), wristSpeedMph: speed ?? null })
  }

  function jumpToFastest() {
    const video = videoRef.current
    if (!video || !summary?.motion) return
    video.pause()
    video.currentTime = summary.motion.contactTime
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

  // Recompute the summary when the analysis finishes or handedness changes.
  useEffect(() => {
    if (status === 'done' && framesRef.current) {
      setSummary(swingSummary(framesRef.current, handedness, ANALYSIS_FPS))
    }
  }, [status, handedness])

  let hint = null
  if (videoUrl && status !== 'analyzing') {
    if (selecting) hint = 'Drag a box around the player (you can pause on a clear frame first).'
    else if (!box && status === 'idle') hint = 'Tip: draw a box around the player for better results.'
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

        {videoUrl && !selecting && status !== 'analyzing' && (
          <button className="secondary" onClick={startRedraw}>
            {box ? 'Redraw player box' : 'Draw player box'}
          </button>
        )}

        <button onClick={onAnalyze} disabled={!videoUrl || status === 'analyzing'}>
          {status === 'analyzing' ? `Analyzing… ${Math.round(progress * 100)}%` : 'Analyze swing'}
        </button>
      </div>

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
            onLoadedMetadata={syncCanvasSize}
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
                <dd>{current.elbowAngle.toFixed(0)}°</dd>
                <dt>Knee angle</dt>
                <dd>{current.kneeAngle.toFixed(0)}°</dd>
                <dt>Wrist above shoulder</dt>
                <dd>{current.wristAboveShoulder.toFixed(2)} torsos</dd>
                <dt>Shoulder–hip separation</dt>
                <dd>{current.shoulderHipSeparation.toFixed(0)}°</dd>
                <dt>Wrist speed</dt>
                <dd>
                  {current.wristSpeedMph === null ? '–' : `${current.wristSpeedMph.toFixed(0)} mph`}
                </dd>
              </dl>
            ) : (
              <p className="muted">No player found in this frame.</p>
            )}
          </div>

          <div className="panel">
            <h2>Whole swing</h2>
            {summary?.motion && (
              <div className="headline">
                <div>
                  <span className="big">{summary.motion.wristSpeedMph.toFixed(0)}</span> mph
                  <div className="muted">swing speed (wrist)</div>
                </div>
                <div>
                  <span className="big">
                    {summary.motion.pathAngle > 0 ? '+' : ''}
                    {summary.motion.pathAngle.toFixed(0)}°
                  </span>
                  <div className="muted">{PATH_LABELS[summary.motion.pathType]}</div>
                </div>
                <button className="secondary" onClick={jumpToFastest}>
                  Jump to fastest moment
                </button>
              </div>
            )}
            {summary ? (
              <dl>
                <dt>Player found in</dt>
                <dd>
                  {summary.framesWithPlayer} / {summary.totalFrames} frames
                </dd>
                <dt>Deepest knee bend</dt>
                <dd>{summary.lowestKneeAngle.toFixed(0)}°</dd>
                <dt>Highest wrist</dt>
                <dd>{summary.highestWrist.toFixed(2)} torsos</dd>
                <dt>Max shoulder–hip separation</dt>
                <dd>{summary.maxSeparation.toFixed(0)}°</dd>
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
