import { getPoseLandmarker } from './poseLandmarker'
import { getRacketDetector } from './racketDetector'
import { focusFromLandmarks, locatePlayer } from './playerFocus'

// Analyze at most this many frames per second. Slow-motion video at 240 fps
// is analyzed at 120, which is plenty and twice as fast.
export const MAX_ANALYSIS_FPS = 120

// MediaPipe requires timestamps that only ever increase, even across
// different videos, so this counter lives for the whole page session.
let lastTimestampMs = 0

// The crop is scaled to this size before detection.
const CROP_SIZE = 512
// The racket is looked for only while a hand moves at least this fast (torso
// lengths per second of video): that covers the hitting zone, about a fifth
// of a swing, and keeps the extra detection cheap.
const RACKET_HAND_SPEED = 2.5
// Wrists, shoulders and hips (MediaPipe landmark numbers), for that check.
const WRISTS = [15, 16]
const SHOULDERS = [11, 12]
const HIPS = [23, 24]

// Playback speed limits while reading frames, and the share of the time
// between frames that detection may use (the rest is headroom, so frames
// are not skipped).
const MIN_PLAYBACK_RATE = 0.1
const MAX_PLAYBACK_RATE = 2
const BUSY_SHARE = 0.6
// When every frame is wanted, show at most this many video frames per
// second, so the browser has time to hand each one over.
const MAX_SHOWN_FPS_EVERY_FRAME = 45
// Analyzing at most 1 in this many video frames counts as sampling: any
// frame close to the wanted time will do.
const SAMPLING_STEP = 3
// A first guess at detection time per frame, in milliseconds, until it is measured.
const FIRST_GUESS_MS = 30
// Stop waiting for frames from playback after this long without one.
const STALL_MS = 1500

function seekTo(video, time, signal) {
  signal?.throwIfAborted()
  if (!video.seeking && video.readyState >= 2 && video.currentTime === time) {
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      clearTimeout(timer)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
      signal?.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve()
    }
    const onSeeked = () => finish()
    const onError = () => finish(new Error('Could not seek in this video'))
    const onAbort = () => finish(signal.reason)
    const timer = setTimeout(() => finish(new Error('Video seek timed out')), 10000)
    video.addEventListener('seeked', onSeeked, { once: true })
    video.addEventListener('error', onError, { once: true })
    signal?.addEventListener('abort', onAbort, { once: true })
    video.currentTime = time
  })
}

// A square of the given size centered on (cx, cy), kept inside the video.
function squareAround(cx, cy, size, video) {
  const side = Math.min(size, video.videoWidth, video.videoHeight)
  const x = Math.min(Math.max(cx - side / 2, 0), video.videoWidth - side)
  const y = Math.min(Math.max(cy - side / 2, 0), video.videoHeight - side)
  return { x, y, w: side, h: side }
}

// The center of the visible body points, in video pixels.
function bodyCenter(landmarks, video) {
  const visible = landmarks.filter((p) => (p.visibility ?? 1) > 0.5)
  const points = visible.length > 0 ? visible : landmarks
  const xs = points.map((p) => p.x * video.videoWidth)
  const ys = points.map((p) => p.y * video.videoHeight)
  return {
    cx: (Math.min(...xs) + Math.max(...xs)) / 2,
    cy: (Math.min(...ys) + Math.max(...ys)) / 2,
  }
}

/**
 * Runs pose detection on whatever frame the video shows now. crop is the
 * area to look at ({ x, y, w, h } in video pixels), or null for the whole
 * frame. Returns { landmarks, worldLandmarks }, both null if nobody was found.
 */
function detectPose(landmarker, video, crop, canvas, fps) {
  lastTimestampMs += 1000 / fps
  if (!crop) {
    const result = landmarker.detectForVideo(video, lastTimestampMs)
    return {
      landmarks: result.landmarks[0] ?? null,
      worldLandmarks: result.worldLandmarks[0] ?? null,
    }
  }
  canvas
    .getContext('2d')
    .drawImage(video, crop.x, crop.y, crop.w, crop.h, 0, 0, CROP_SIZE, CROP_SIZE)
  const result = landmarker.detectForVideo(canvas, lastTimestampMs)
  if (!result.landmarks[0]) return { landmarks: null, worldLandmarks: null }
  return {
    // Convert from crop coordinates back to whole-video coordinates.
    landmarks: result.landmarks[0].map((p) => ({
      ...p,
      x: (crop.x + p.x * crop.w) / video.videoWidth,
      y: (crop.y + p.y * crop.h) / video.videoHeight,
    })),
    worldLandmarks: result.worldLandmarks[0],
  }
}

// How fast either hand moves in the image between two frames, in torso
// lengths per second of video, or 0 if unknown.
function handSpeed(a, b, aspect) {
  if (!a?.landmarks || !b?.landmarks || a.time === b.time) return 0
  const mid = (l, [i, j]) => ({ x: ((l[i].x + l[j].x) / 2) * aspect, y: (l[i].y + l[j].y) / 2 })
  const top = mid(b.landmarks, SHOULDERS)
  const bottom = mid(b.landmarks, HIPS)
  const torso = Math.hypot(top.x - bottom.x, top.y - bottom.y)
  if (torso < 1e-4) return 0
  const moved = Math.max(...WRISTS.map((w) =>
    Math.hypot((b.landmarks[w].x - a.landmarks[w].x) * aspect, b.landmarks[w].y - a.landmarks[w].y)))
  return moved / torso / Math.abs(b.time - a.time)
}

/**
 * Finds the racket in the frame the video shows now (or in the crop already
 * drawn on `canvas`). Returns up to three boxes { x0, y0, x1, y1, score }
 * in whole-video coordinates from 0 to 1.
 */
function detectRacket(detector, video, crop, canvas) {
  const result = detector.detect(crop ? canvas : video)
  const w = crop ? CROP_SIZE : video.videoWidth
  const h = crop ? CROP_SIZE : video.videoHeight
  return result.detections.map((d) => {
    const b = d.boundingBox
    const toVideo = (px, py) => crop
      ? { x: (crop.x + (px / w) * crop.w) / video.videoWidth, y: (crop.y + (py / h) * crop.h) / video.videoHeight }
      : { x: px / w, y: py / h }
    const a = toVideo(b.originX, b.originY)
    const c = toVideo(b.originX + b.width, b.originY + b.height)
    return { x0: a.x, y0: a.y, x1: c.x, y1: c.y, score: d.categories[0]?.score ?? 0 }
  })
}

/**
 * Steps through the video at `fps` frames per second and runs pose detection
 * on each frame.
 *
 * Frames are read by playing the video (slowly enough for detection to keep
 * up), because decoding forward is cheap. Jumping to a frame can mean
 * decoding seconds of video first. Any frame playback skips is filled in by
 * jumping to it afterward.
 *
 * options:
 *   range:      { start, end } in seconds, to analyze only part of the video
 *               (default: all of it)
 *   videoFps:   the video's own frame rate (default: fps)
 *   playerBox:  { x, y, w, h } in video pixels, the area around the player.
 *               Players are often small in tennis footage, and the model
 *               misses people who take up only a small part of the frame, so
 *               only that area is analyzed. The area follows the player from
 *               frame to frame. Without a box, the whole frame is used.
 *   startCrop:  a crop from an earlier pass to start from instead of
 *               playerBox, for when the player has moved since the box was
 *               drawn
 *   autoFocus:  locate a player in overlapping zoomed regions when no manual
 *               playerBox/startCrop is supplied (default: true)
 *   onFocus:    called before automatic player acquisition
 *   onProgress: called with the share of frames done, from 0 to 1
 *   signal:     an AbortSignal; analysis stops with an AbortError when it fires
 *   maxPlaybackRate: optional playback cap for a sparse search (default: 2)
 *   racket:     also look for the racket while a hand moves fast (default: false)
 *
 * Returns one entry per frame:
 *   { time, crop, landmarks, worldLandmarks }
 * crop:           the area that was analyzed, in video pixels
 * landmarks:      33 points in image coordinates (x, y from 0 to 1 across the
 *                 whole video), for drawing
 * worldLandmarks: the same 33 points in meters, centered on the hips, for angles
 * landmarks and worldLandmarks are null when no person was found.
 * rackets:        with options.racket, racket boxes found in the frame (see
 *                 detectRacket), or null where it was not looked for
 */
export async function analyzeVideo(video, fps, options = {}) {
  const { range, playerBox, startCrop, onProgress, signal } = options
  const videoFps = options.videoFps ?? fps
  const maxPlaybackRate = options.maxPlaybackRate ?? MAX_PLAYBACK_RATE
  const landmarker = await getPoseLandmarker()
  // The racket is optional: analysis goes on without it if the model fails.
  let racketDetector = options.racket ? await getRacketDetector().catch(() => null) : null
  signal?.throwIfAborted()
  const start = range?.start ?? 0
  const end = Math.min(range?.end ?? video.duration, video.duration)
  const frameCount = Math.max(0, Math.floor((end - start) * fps))
  // Aim for the middle of each frame so it is clear which one is meant.
  const timeOf = (i) => start + (i + 0.5) / fps
  const frames = new Array(frameCount).fill(null)
  let done = 0

  const canvas = document.createElement('canvas')
  canvas.width = CROP_SIZE
  canvas.height = CROP_SIZE

  // Make the square a bit bigger than the box so arms and racket stay inside.
  let size = null
  let firstCrop = null
  const automatic = !startCrop && !playerBox && options.autoFocus !== false && video.videoWidth > 0
  let locator = null
  let lastLocateTime = -Infinity
  let missedFrames = 0
  if (startCrop) {
    size = startCrop.w
    firstCrop = startCrop
  } else if (playerBox) {
    size = Math.max(playerBox.w, playerBox.h) * 1.3
    firstCrop = squareAround(playerBox.x + playerBox.w / 2, playerBox.y + playerBox.h / 2, size, video)
  } else if (automatic && frameCount > 0) {
    options.onFocus?.()
    // Keep the original full-frame path available if a device cannot create
    // the optional image-mode locator alongside the video tracker.
    locator = await getPoseLandmarker('IMAGE').catch(() => null)
    signal?.throwIfAborted()
    await seekTo(video, timeOf(0), signal)
    firstCrop = locator ? locatePlayer(video, locator, canvas, signal) : null
    size = firstCrop?.w ?? null
    lastLocateTime = timeOf(0)
  }

  // Detect frame i from what the video shows now, cropping around where the
  // player was in the nearest frame already done.
  const analyzeFrame = (i) => {
    let crop = firstCrop
    for (let d = 1; crop && d <= frameCount; d++) {
      const near = frames[i - d] ?? frames[i + d]
      if (!near) continue
      if (near.landmarks) {
        const { cx, cy } = bodyCenter(near.landmarks, video)
        crop = squareAround(cx, cy, size, video)
      } else {
        crop = near.crop
      }
      break
    }
    if (locator && missedFrames >= Math.max(2, Math.round(fps * 0.35)) &&
      Math.abs(timeOf(i) - lastLocateTime) >= 1) {
      lastLocateTime = timeOf(i)
      const found = locatePlayer(video, locator, canvas, signal, crop)
      if (found) { crop = found; firstCrop = found; size = found.w }
    }
    const pose = detectPose(landmarker, video, crop, canvas, fps)
    const aspectRatio = video.videoWidth / video.videoHeight
    frames[i] = { time: timeOf(i), crop, aspectRatio, ...pose, rackets: null }
    if (racketDetector && pose.landmarks) {
      // Compare with the nearest frame already done on either side.
      let near = null
      for (let d = 1; d <= 2 && !near; d++) near = frames[i - d]?.landmarks ? frames[i - d] : frames[i + d]?.landmarks ? frames[i + d] : null
      if (handSpeed(near, frames[i], aspectRatio) >= RACKET_HAND_SPEED) {
        try {
          frames[i].rackets = detectRacket(racketDetector, video, crop, canvas)
        } catch (err) {
          // Racket speed is extra: carry on without it (hand speed is shown).
          console.warn('Racket detection stopped:', err)
          racketDetector = null
        }
      }
    }
    missedFrames = pose.landmarks ? 0 : missedFrames + 1
    if (automatic && !firstCrop && pose.landmarks) {
      firstCrop = focusFromLandmarks(pose.landmarks, video.videoWidth, video.videoHeight)
      size = firstCrop?.w ?? null
    }
    done++
    onProgress?.(done / frameCount)
  }

  if (frameCount > 0 && 'requestVideoFrameCallback' in video) {
    const isDone = (i) => frames[i] !== null
    await readByPlaying(video, { start, end, fps, videoFps, frameCount, analyzeFrame, isDone, signal, maxPlaybackRate })
  }

  // Fill in anything playback skipped (or everything, without playback).
  for (let i = 0; i < frameCount; i++) {
    if (frames[i]) continue
    signal?.throwIfAborted()
    await seekTo(video, timeOf(i), signal)
    signal?.throwIfAborted()
    analyzeFrame(i)
  }
  return frames
}

/**
 * Plays the video from start to end and calls analyzeFrame(i) for each
 * analysis frame i that playback shows. Adjusts the playback speed so
 * detection keeps up. Frames that go by too fast are skipped and left for
 * the caller to fill in.
 *
 * When analyzing every frame (or close to it), only the exact frame counts.
 * When sampling a few frames per second, the nearest frame shown will do.
 */
async function readByPlaying(
  video,
  { start, end, fps, videoFps, frameCount, analyzeFrame, isDone, signal, maxPlaybackRate },
) {
  await seekTo(video, start, signal)
  const sampling = videoFps / fps >= SAMPLING_STEP
  let busyMs = FIRST_GUESS_MS
  const rateFor = (ms) => {
    let rate = (BUSY_SHARE * 1000) / (ms * fps)
    // Leave enough display callbacks for the requested samples, even when
    // detection itself is fast. Missing samples otherwise need costly seeks.
    rate = Math.min(rate, MAX_SHOWN_FPS_EVERY_FRAME / (sampling ? fps : videoFps))
    return Math.min(maxPlaybackRate, Math.max(MIN_PLAYBACK_RATE, rate))
  }
  video.playbackRate = rateFor(busyMs)

  await new Promise((resolve, reject) => {
    let stallTimer = null
    let callbackId = null
    let finished = false
    const finish = (err) => {
      if (finished) return
      finished = true
      clearTimeout(stallTimer)
      if (callbackId !== null) video.cancelVideoFrameCallback(callbackId)
      video.removeEventListener('ended', onEnded)
      signal?.removeEventListener('abort', onAbort)
      video.pause()
      if (err) reject(err)
      else resolve()
    }
    const onEnded = () => finish()
    const onAbort = () => finish(signal.reason)
    const watch = () => {
      clearTimeout(stallTimer)
      stallTimer = setTimeout(() => finish(), STALL_MS)
    }

    const onFrame = (_now, metadata) => {
      if (finished) return
      if (signal?.aborted) {
        onAbort()
        return
      }
      const shown = metadata.mediaTime
      if (shown >= end) {
        finish()
        return
      }
      let i
      if (sampling) {
        // The analysis frame nearest the middle of the frame on screen.
        i = Math.round((shown + 0.5 / videoFps - start) * fps - 0.5)
      } else {
        // The analysis frame whose time falls inside the frame on screen.
        i = Math.ceil((shown - start) * fps - 0.5 - 1e-3)
        if (start + (i + 0.5) / fps >= shown + 1 / videoFps) i = -1
      }
      if (i >= 0 && i < frameCount && !isDone(i)) {
        const t0 = performance.now()
        try {
          analyzeFrame(i)
        } catch (error) {
          finish(error)
          return
        }
        busyMs = 0.8 * busyMs + 0.2 * (performance.now() - t0)
        video.playbackRate = rateFor(busyMs)
      }
      watch()
      callbackId = video.requestVideoFrameCallback(onFrame)
    }

    video.addEventListener('ended', onEnded)
    signal?.addEventListener('abort', onAbort)
    if (signal?.aborted) {
      onAbort()
      return
    }
    callbackId = video.requestVideoFrameCallback(onFrame)
    watch()
    video.play().catch(() => finish())
  })
}
