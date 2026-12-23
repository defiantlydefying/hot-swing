import { analyzeVideo } from './analyzeVideo'
import { loadHiddenVideo } from './hiddenVideo'
import { findSwings, SWING_AFTER_SECONDS, SWING_BEFORE_SECONDS } from '../analysis/motion'

// The quick first pass looks at this many frames per second: enough to see
// where the wrist speeds up, at a fraction of the work of every frame.
const SCAN_FPS = { fast: 6, thorough: 10 }
// The scan samples each second of the original action, even
// when slow motion stretches that action over a much longer clip.
export const scanFrameRate = (fps, slowMotion = 1, quality = 'fast') =>
  Math.min((SCAN_FPS[quality] ?? SCAN_FPS.fast) / slowMotion, fps)
const SCAN_MAX_PLAYBACK_RATE = 8
// Ranges this short are analyzed in full right away; a first pass would not
// save time.
const QUICK_RANGE_SECONDS = 5
// Extra time analyzed on each side of a swing, because the first pass only
// roughly knows when the swing happened.
const SWING_MARGIN_SECONDS = 0.2

/**
 * Finds each swing in the range, then analyzes only the time around each one
 * at full detail. A long clip with a few swings takes a fraction of the time
 * it would take to analyze every frame.
 *
 * Works on a hidden copy of the video at `url`, so the visible one can still
 * be watched. Each swing is passed to onSwing as soon as it is ready:
 *   { start, end, peakTime, frames }
 * start, end: the analyzed time, in seconds
 * peakTime:   roughly when the swing is fastest
 * frames:     as returned by analyzeVideo, at `fps`
 *
 * options:
 *   range, videoFps, playerBox, signal: as for analyzeVideo
 *   handedness, slowMotion:   as for findSwings
 *   scanQuality:              'fast' (default) or 'thorough'
 *   scanCache:                optional caller-owned Map; stores completed scans
 *   onProgress:               called with { step, swing, swings, fraction }:
 *                             step is 'finding' or 'analyzing'; swing and
 *                             swings say which swing is being analyzed
 *
 * Returns every swing, in order. An empty list means no swing was found.
 */
export async function analyzeSwings(url, fps, options) {
  const { range, playerBox, videoFps, signal, handedness, slowMotion = 1, onProgress, onSwing } =
    options
  const { video, dispose } = await loadHiddenVideo(url)
  try {
    const start = range?.start ?? 0
    const end = Math.min(range?.end ?? video.duration, video.duration)

    if (end - start <= QUICK_RANGE_SECONDS) {
      return await analyzeAllAtOnce(video, fps, { ...options, range: { start, end } })
    }

    // First pass: a few frames per second, just to find the swings.
    const cache = options.scanCache
    async function search(quality, checking = false) {
      const scanFps = scanFrameRate(fps, slowMotion, quality)
      const cacheKey = JSON.stringify({ url, start, end, scanFps, videoFps, playerBox })
      let scan = cache?.get(cacheKey)
      if (scan) {
        onProgress?.({ step: 'finding', fraction: 1, cached: true, checking })
      } else {
        scan = await analyzeVideo(video, scanFps, {
          range: { start, end }, videoFps, playerBox, signal,
          onFocus: () => onProgress?.({ step: 'player', fraction: 0 }),
          maxPlaybackRate: SCAN_MAX_PLAYBACK_RATE,
          onProgress: (fraction) => onProgress?.({ step: 'finding', fraction, checking }),
        })
        signal?.throwIfAborted()
        if (cache) {
          if (cache.size >= 2) cache.delete(cache.keys().next().value)
          cache.set(cacheKey, scan)
        }
      }
      signal?.throwIfAborted()
      return {
        scan,
        peakTimes: findSwings(scan, handedness, scanFps, slowMotion).map((sw) => scan[sw.peakIndex].time),
      }
    }
    let { scan, peakTimes } = await search(options.scanQuality ?? 'fast')
    // Choose the extra work automatically only when the quick scan found
    // nothing. Keep both scans cached so a repeated attempt does not redo them.
    if (peakTimes.length === 0 && options.scanQuality !== 'thorough') {
      ;({ scan, peakTimes } = await search('thorough', true))
    }

    // Second pass: every frame around each swing, one swing at a time.
    const before = SWING_BEFORE_SECONDS * slowMotion + SWING_MARGIN_SECONDS
    const after = SWING_AFTER_SECONDS * slowMotion + SWING_MARGIN_SECONDS
    const swings = []
    for (const [k, peakTime] of peakTimes.entries()) {
      // Neighboring swings split the time between them at the midpoint.
      const prevLimit = k > 0 ? (peakTimes[k - 1] + peakTime) / 2 : start
      const nextLimit = k < peakTimes.length - 1 ? (peakTime + peakTimes[k + 1]) / 2 : end
      const swingRange = {
        start: Math.max(prevLimit, peakTime - before),
        end: Math.min(nextLimit, peakTime + after),
      }
      const frames = await analyzeVideo(video, fps, {
        range: swingRange,
        videoFps,
        // Start from where the first pass last saw the player.
        startCrop: cropNear(scan, swingRange.start),
        racket: true,
        signal,
        onProgress: (fraction) =>
          onProgress?.({ step: 'analyzing', swing: k, swings: peakTimes.length, fraction }),
      })
      const swing = { ...swingRange, peakTime, frames }
      swings.push(swing)
      onSwing?.(swing)
    }
    return swings
  } finally {
    dispose()
  }
}

// A short range: analyze every frame, then split it into swings.
async function analyzeAllAtOnce(video, fps, options) {
  const { range, playerBox, videoFps, signal, handedness, slowMotion = 1, onProgress, onSwing } =
    options
  const frames = await analyzeVideo(video, fps, {
    range,
    videoFps,
    playerBox,
    racket: true,
    signal,
    onFocus: () => onProgress?.({ step: 'player', fraction: 0 }),
    onProgress: (fraction) => onProgress?.({ step: 'analyzing', fraction }),
  })
  if (frames.length === 0) return []
  const found = findSwings(frames, handedness, fps, slowMotion)
  // No clear swing: keep the whole range so the frames can still be looked at.
  const parts =
    found.length > 0
      ? found.map((sw) => ({
          frames: frames.slice(sw.startIndex, sw.endIndex + 1),
          peakTime: frames[sw.peakIndex].time,
        }))
      : [{ frames, peakTime: undefined }]

  const swings = parts.map(({ frames: part, peakTime }) => ({
    start: part[0].time - 0.5 / fps,
    end: part[part.length - 1].time + 0.5 / fps,
    peakTime,
    frames: part,
  }))
  swings.forEach((sw) => onSwing?.(sw))
  return swings
}

// The tracked crop from the first-pass frame closest to `time`, if any.
function cropNear(scan, time) {
  let best = null
  for (const f of scan) {
    if (!f.crop || !f.landmarks) continue
    if (!best || Math.abs(f.time - time) < Math.abs(best.time - time)) best = f
  }
  return best?.crop ?? scan[0]?.crop ?? null
}
