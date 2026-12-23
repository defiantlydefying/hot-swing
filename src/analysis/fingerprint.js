import { frameMetrics, isReliable, LM, sideJoints } from './angles'

// A pose fingerprint of one stroke: how the body moved around contact, as a
// few joint measurements sampled at fixed moments. Two analyses of the same
// clip give nearly the same fingerprint, even after re-encoding, trimming or
// cropping, because the body moved the same way. Two different swings never
// match that closely, even from the same player. Used to spot a clip that was
// already entered in a duel. Built from pose numbers only, never video.

// The stretch of the stroke that is sampled, in real seconds around contact.
const BEFORE_SECONDS = 0.5
const AFTER_SECONDS = 0.3
const SAMPLES = 24
// A fingerprint needs this share of samples measured in every channel.
const MIN_FILLED = 0.75

// The measurements followed over time.
function channels(frame, handedness) {
  const m = frameMetrics(frame, handedness)
  const j = sideJoints(handedness)
  let reachX = null
  let reachY = null
  const points = [j.wrist, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP]
  if (points.every((p) => isReliable(frame, p))) {
    const w = frame.worldLandmarks
    const sx = (w[LM.LEFT_SHOULDER].x + w[LM.RIGHT_SHOULDER].x) / 2
    const sy = (w[LM.LEFT_SHOULDER].y + w[LM.RIGHT_SHOULDER].y) / 2
    const hx = (w[LM.LEFT_HIP].x + w[LM.RIGHT_HIP].x) / 2
    const hy = (w[LM.LEFT_HIP].y + w[LM.RIGHT_HIP].y) / 2
    const torso = Math.hypot(sx - hx, sy - hy) || 1
    reachX = (w[j.wrist].x - sx) / torso
    reachY = (w[j.wrist].y - sy) / torso
  }
  return [m.elbowAngle, m.kneeAngle, m.shoulderHipSeparation, reachX, reachY]
}

/**
 * The fingerprint of the stroke whose contact is at motion.contactIndex.
 * Returns an array of channels (each SAMPLES numbers, scaled to mean 0 and
 * spread 1), or null if too little of the stroke was tracked.
 */
export function swingPrint(frames, handedness, fps, { motion, slowMotion = 1 } = {}) {
  if (!motion || !Number.isFinite(motion.contactIndex)) return null
  const realFps = fps * slowMotion
  const contact = motion.contactIndex
  const values = frames.map((f) => (f?.worldLandmarks ? channels(f, handedness) : null))
  const count = values.find(Boolean)?.length ?? 0
  if (!count) return null
  const prints = []
  for (let c = 0; c < count; c++) {
    const series = []
    for (let s = 0; s < SAMPLES; s++) {
      const offset = -BEFORE_SECONDS + ((BEFORE_SECONDS + AFTER_SECONDS) * s) / (SAMPLES - 1)
      const at = contact + offset * realFps
      // Linear interpolation between the two nearest frames.
      const i = Math.floor(at)
      const a = values[i]?.[c]
      const b = values[i + 1]?.[c]
      const t = at - i
      series.push(Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * t
        : Number.isFinite(a) ? a : Number.isFinite(b) ? b : null)
    }
    const known = series.filter((v) => v !== null)
    if (known.length < SAMPLES * MIN_FILLED) return null
    const mean = known.reduce((sum, v) => sum + v, 0) / known.length
    const spread = Math.sqrt(known.reduce((sum, v) => sum + (v - mean) ** 2, 0) / known.length) || 1
    prints.push(series.map((v) => (v === null ? null : (v - mean) / spread)))
  }
  return prints
}

/**
 * How alike two fingerprints are: the average correlation of their channels,
 * from -1 to 1 (1 = the same movement). null if either is missing.
 */
export function printSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return null
  let total = 0
  for (let c = 0; c < a.length; c++) {
    let sum = 0
    let n = 0
    for (let s = 0; s < a[c].length; s++) {
      if (a[c][s] === null || b[c][s] === null) continue
      sum += a[c][s] * b[c][s]
      n++
    }
    total += n ? sum / n : 0
  }
  return total / a.length
}

// Strokes match when their fingerprints are this alike...
const MATCH_SIMILARITY = 0.7
// ...and the matches line up in time: trimming a clip shifts every stroke by
// the same amount, so in a reused clip the time offsets agree (seconds).
const OFFSET_TOLERANCE = 0.05
// A clip is reused when at least this many strokes, and this share of its
// strokes, match one earlier entry. Tested on a ball-machine session, the
// hardest case (one player, a steady rhythm): a re-analyzed or trimmed copy
// matched 75–100% of its strokes, different clips at most 50%.
const MIN_MATCHED = 3
const MIN_MATCHED_SHARE = 0.6

/**
 * How many of a clip's strokes match another clip's, lined up in time.
 * Each clip is a list of { time, print } (time in seconds within the clip).
 * Returns { matched, share }.
 */
export function clipOverlap(clip, earlier) {
  const pairs = []
  for (const a of clip) {
    for (const b of earlier) {
      const similarity = printSimilarity(a.print, b.print)
      if (similarity !== null && similarity >= MATCH_SIMILARITY) pairs.push({ a, b, offset: a.time - b.time })
    }
  }
  let matched = 0
  for (const p of pairs) {
    const together = pairs.filter((q) => Math.abs(q.offset - p.offset) <= OFFSET_TOLERANCE)
    matched = Math.max(matched, Math.min(new Set(together.map((q) => q.a)).size, new Set(together.map((q) => q.b)).size))
  }
  return { matched, share: clip.length ? matched / clip.length : 0 }
}

/** Whether a clip repeats an earlier one (see clipOverlap). */
export function isReusedClip(clip, earlier) {
  const { matched, share } = clipOverlap(clip, earlier)
  return matched >= MIN_MATCHED && share >= MIN_MATCHED_SHARE
}
