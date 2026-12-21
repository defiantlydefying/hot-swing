import { loadHiddenVideo } from './hiddenVideo'

const COMMON_RATES = [24, 25, 30, 48, 50, 60, 120, 240]
const FALLBACK_FPS = 30
const SAMPLES = 12

/**
 * Finds the video's real frame rate by playing it briefly and timing the
 * frames the browser shows. Browsers do not report the frame rate directly.
 *
 * Plays at quarter speed so that even 240 fps video shows every frame on a
 * 60 Hz screen. Falls back to 30 fps if the browser cannot measure it.
 */
export async function detectFrameRate(video) {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return FALLBACK_FPS

  const times = []
  const originalRate = video.playbackRate
  video.currentTime = 0
  video.playbackRate = 0.25

  const measured = new Promise((resolve) => {
    const onFrame = (_now, metadata) => {
      times.push(metadata.mediaTime)
      if (times.length < SAMPLES) video.requestVideoFrameCallback(onFrame)
      else resolve()
    }
    video.requestVideoFrameCallback(onFrame)
  })
  const timeout = new Promise((resolve) => setTimeout(resolve, 3000))

  try {
    await video.play()
    await Promise.race([measured, timeout])
  } catch {
    return FALLBACK_FPS
  } finally {
    video.pause()
    video.playbackRate = originalRate
  }

  const gaps = times
    .slice(1)
    .map((t, i) => t - times[i])
    .filter((g) => g > 0)
    .sort((a, b) => a - b)
  if (gaps.length < 3) return FALLBACK_FPS

  // The smallest common gap is one frame (larger gaps mean a skipped frame).
  const oneFrame = gaps[Math.floor(gaps.length / 4)]
  const fps = 1 / oneFrame
  return COMMON_RATES.reduce((best, r) => (Math.abs(r - fps) < Math.abs(best - fps) ? r : best))
}

/**
 * Measures the frame rate of the video at `url` using a hidden copy of it,
 * so it can run in the background while the visible video is in use.
 */
export async function detectFrameRateOfUrl(url) {
  let hidden = null
  try {
    hidden = await loadHiddenVideo(url)
    return await detectFrameRate(hidden.video)
  } catch {
    return FALLBACK_FPS
  } finally {
    hidden?.dispose()
  }
}
