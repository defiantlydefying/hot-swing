import { getPoseLandmarker } from './poseLandmarker'

// Analyze at most this many frames per second. Slow-motion video at 240 fps
// is analyzed at 120, which is plenty and twice as fast.
export const MAX_ANALYSIS_FPS = 120

// MediaPipe requires timestamps that only ever increase, even across
// different videos, so this counter lives for the whole page session.
let lastTimestampMs = 0

// The crop is scaled to this size before detection.
const CROP_SIZE = 512

function seekTo(video, time) {
  return new Promise((resolve) => {
    video.addEventListener('seeked', resolve, { once: true })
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
 * Steps through the video at `fps` frames per second and runs pose detection
 * on each frame. range ({ start, end } in seconds) limits it to part of the
 * video; without it, the whole video is analyzed.
 *
 * playerBox ({ x, y, w, h } in video pixels) is the area around the player.
 * Players are often small in tennis footage, and the model misses people who
 * take up only a small part of the frame, so only that area is analyzed.
 * The area follows the player from frame to frame. Without a box, the whole
 * frame is used.
 *
 * Returns one entry per frame:
 *   { time, crop, landmarks, worldLandmarks }
 * crop:           the area that was analyzed, in video pixels
 * landmarks:      33 points in image coordinates (x, y from 0 to 1 across the
 *                 whole video), for drawing
 * worldLandmarks: the same 33 points in meters, centered on the hips, for angles
 * landmarks and worldLandmarks are null when no person was found.
 */
export async function analyzeVideo(video, playerBox, fps, range, onProgress) {
  const landmarker = await getPoseLandmarker()
  const start = range?.start ?? 0
  const end = Math.min(range?.end ?? video.duration, video.duration)
  const frameCount = Math.floor((end - start) * fps)
  const frames = []

  const canvas = document.createElement('canvas')
  canvas.width = CROP_SIZE
  canvas.height = CROP_SIZE
  const ctx = canvas.getContext('2d')

  // Make the square a bit bigger than the box so arms and racket stay inside.
  const size = playerBox ? Math.max(playerBox.w, playerBox.h) * 1.3 : null
  let crop = playerBox
    ? squareAround(playerBox.x + playerBox.w / 2, playerBox.y + playerBox.h / 2, size, video)
    : null

  for (let i = 0; i < frameCount; i++) {
    // Aim for the middle of each frame so seeking lands on the right one.
    const time = start + (i + 0.5) / fps
    await seekTo(video, time)
    lastTimestampMs += 1000 / fps

    let landmarks = null
    let worldLandmarks = null

    if (crop) {
      ctx.drawImage(video, crop.x, crop.y, crop.w, crop.h, 0, 0, CROP_SIZE, CROP_SIZE)
      const result = landmarker.detectForVideo(canvas, lastTimestampMs)
      if (result.landmarks[0]) {
        // Convert from crop coordinates back to whole-video coordinates.
        landmarks = result.landmarks[0].map((p) => ({
          ...p,
          x: (crop.x + p.x * crop.w) / video.videoWidth,
          y: (crop.y + p.y * crop.h) / video.videoHeight,
        }))
        worldLandmarks = result.worldLandmarks[0]
      }
    } else {
      const result = landmarker.detectForVideo(video, lastTimestampMs)
      landmarks = result.landmarks[0] ?? null
      worldLandmarks = result.worldLandmarks[0] ?? null
    }

    frames.push({ time, crop, landmarks, worldLandmarks })

    // Follow the player: center the next frame's crop on where they are now.
    if (crop && landmarks) {
      const { cx, cy } = bodyCenter(landmarks, video)
      crop = squareAround(cx, cy, size, video)
    }

    onProgress?.((i + 1) / frameCount)
  }

  await seekTo(video, start)
  return frames
}
