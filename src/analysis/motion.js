import { isReliable, sideJoints } from './angles'

const MPS_TO_MPH = 2.23694
// Real wrist speeds stay well under this (top pros reach roughly 20 m/s).
// Anything faster is a tracking glitch, like a body point jumping between frames.
const MAX_REAL_WRIST_MPS = 30
// Positions are averaged over this much time to steady the jitter.
const SMOOTHING_SECONDS = 1 / 30
// Time on each side of contact used to measure the swing path.
const PATH_WINDOW_SECONDS = 0.1
// Swings at least this fraction of the fastest swing's speed count as swings.
const MIN_SWING_FRACTION = 0.5
// Real-time seconds that must separate two swings.
const MIN_SECONDS_BETWEEN_SWINGS = 0.8
// Real-time seconds before and after a swing's fastest moment that belong to it.
export const SWING_BEFORE_SECONDS = 0.8
export const SWING_AFTER_SECONDS = 0.6
// Contact candidates are hand-speed peaks at least this share of the swing's
// fastest, and the stroke's sweep is measured over this long each side.
const CONTACT_MIN_FRACTION = 0.6
const SWEEP_SECONDS = 0.12
// Swing path angles (degrees) that count as topspin or slice.
const TOPSPIN_MIN_ANGLE = 10
const SLICE_MAX_ANGLE = -5

/**
 * The hitting wrist's position in every frame, in meters (world landmarks),
 * or null where it is not reliable. Positions are averaged with nearby
 * frames, because speeds come from differences between frames and small
 * jitter would otherwise look like speed.
 */
function wristTrack(frames, handedness, fps) {
  const { wrist } = sideJoints(handedness)
  const raw = frames.map((f) => (isReliable(f, wrist) ? f.worldLandmarks[wrist] : null))
  const reach = Math.max(1, Math.round((SMOOTHING_SECONDS * fps) / 2))

  return raw.map((p, i) => {
    if (!p) return null
    const near = raw.slice(Math.max(0, i - reach), i + reach + 1).filter(Boolean)
    const avg = (k) => near.reduce((s, q) => s + q[k], 0) / near.length
    return { x: avg('x'), y: avg('y'), z: avg('z') }
  })
}

/**
 * Wrist velocity in meters per second of real time at every frame (null
 * where unknown), from the frames on either side. slowMotion is how many
 * times slower than real life the clip plays (1 for normal video).
 */
function wristVelocities(track, fps, slowMotion) {
  return track.map((_, i) => {
    const before = track[i - 1]
    const after = track[i + 1]
    if (!before || !after) return null
    const dt = 2 / fps / slowMotion
    const v = {
      x: (after.x - before.x) / dt,
      y: (after.y - before.y) / dt,
      z: (after.z - before.z) / dt,
    }
    return Math.hypot(v.x, v.y, v.z) > MAX_REAL_WRIST_MPS ? null : v
  })
}

/**
 * The top of the speed curve. The true peak usually falls between two
 * frames, so fit a curve through the fastest frame and its neighbors and
 * take the curve's highest point instead of just the fastest frame.
 */
function peakBetweenFrames(speeds, i) {
  const a = speeds[i - 1]
  const b = speeds[i]
  const c = speeds[i + 1]
  if (a === null || a === undefined || c === null || c === undefined) return b
  const curve = a - 2 * b + c
  if (curve >= 0) return b
  return b - ((a - c) * (a - c)) / (8 * curve)
}

// The hitting hand's image position in torso lengths (so it does not depend
// on how far away the player is), or null where it is not reliable.
function imageHandTrack(frames, handedness) {
  const { shoulder, hip, wrist } = sideJoints(handedness)
  return frames.map((f) => {
    if (![shoulder, hip, wrist].every((p) => isReliable(f, p))) return null
    const ratio = Number.isFinite(f.aspectRatio) ? f.aspectRatio : 1
    const top = f.landmarks[shoulder], bottom = f.landmarks[hip], hand = f.landmarks[wrist]
    const torso = Math.hypot((top.x - bottom.x) * ratio, top.y - bottom.y)
    return torso < 1e-4 ? null : { x: (hand.x * ratio) / torso, y: hand.y / torso }
  })
}

// The tracked point nearest to `target`, searching from `target` toward `toward`.
function nearestTracked(track, target, toward) {
  const step = toward > target ? 1 : -1
  for (let i = target; i !== toward; i += step) if (track[i]) return track[i]
  return null
}

/**
 * Wrist velocities (m/s, real time) and speeds (mph) for every frame.
 */
export function wristSpeeds(frames, handedness, fps, slowMotion = 1) {
  const track = wristTrack(frames, handedness, fps)
  const velocities = wristVelocities(track, fps, slowMotion)
  const speeds = velocities.map((v) => (v ? Math.hypot(v.x, v.y, v.z) * MPS_TO_MPH : null))
  return { velocities, speeds }
}

// Swing discovery needs a stable motion signal, not a physical speed. A
// monocular depth estimate can jump behind a fence even when the image wrist
// barely moves. Use visible wrist motion relative to the shoulder, normalized
// by torso length, to reject those depth-only bursts and camera translation.
export function projectedArmSpeeds(frames, handedness, fps, slowMotion = 1) {
  const { shoulder, hip, wrist } = sideJoints(handedness)
  const raw = frames.map((frame) => {
    if (![shoulder, hip, wrist].every((index) => isReliable(frame, index))) return null
    const arm = frame.landmarks[wrist], top = frame.landmarks[shoulder], bottom = frame.landmarks[hip]
    const ratio = Number.isFinite(frame.aspectRatio) ? frame.aspectRatio : 1
    const torso = Math.hypot((top.x - bottom.x) * ratio, top.y - bottom.y)
    if (torso < 1e-4) return null
    return { x:(arm.x - top.x) * ratio / torso, y:(arm.y - top.y) / torso }
  })
  // The last reading before the arm drops out of view (and the first after)
  // is often off, as the wrist slides behind the body. In a sparse scan that
  // one drift can look faster than any real swing and hide them all, so
  // readings at the edge of a gap are left out.
  const steady = raw.map((p, i) => (p && raw[i - 1] !== null && raw[i + 1] !== null ? p : null))
  const reach = Math.max(1, Math.round(SMOOTHING_SECONDS * fps * slowMotion / 2))
  const track = steady.map((p, i) => {
    if (!p) return null
    const near = steady.slice(Math.max(0, i - reach), i + reach + 1).filter(Boolean)
    return { x:near.reduce((sum, q) => sum + q.x, 0) / near.length,
      y:near.reduce((sum, q) => sum + q.y, 0) / near.length }
  })
  return track.map((p, i) => {
    const a = track[i - 1], b = track[i + 1]
    return p && a && b ? Math.hypot(b.x - a.x, b.y - a.y) * fps * slowMotion / 2 : null
  })
}

/**
 * Finds each separate swing in the clip, so a clip with several shots can be
 * looked at one swing at a time. A swing is a burst of wrist speed at least
 * half as fast as the fastest one in the clip.
 *
 * Returns [{ peakIndex, startIndex, endIndex }] in the order they happen.
 */
export function findSwings(frames, handedness, fps, slowMotion = 1) {
  const imageSpeeds = projectedArmSpeeds(frames, handedness, fps, slowMotion)
  const speeds = imageSpeeds.filter((v) => v !== null).length >= 3
    ? imageSpeeds : wristSpeeds(frames, handedness, fps, slowMotion).speeds
  // A short real-time median rejects isolated pose glitches while preserving
  // sustained stroke motion. Discovery and displayed mph are separate signals.
  const reach = Math.max(1, Math.round(0.05 * fps * slowMotion))
  const smooth = speeds.map((s, i) => {
    const near = speeds.slice(Math.max(0, i - reach), i + reach + 1).filter((v) => v !== null).sort((a,b) => a-b)
    return s === null || near.length === 0 ? null : near[Math.floor(near.length / 2)]
  })
  const known = smooth.filter((v) => v !== null)
  if (known.length === 0) return []
  const fastest = Math.max(...known)
  // A motionless wrist has no swing, even though zero meets a relative
  // threshold of half of zero. Ignore floating-point noise as well.
  if (fastest <= 1e-6) return []

  // Video frames per real-time second (slow motion stretches a swing over more frames).
  const framesPerSecond = fps * slowMotion
  const separation = Math.round(MIN_SECONDS_BETWEEN_SWINGS * framesPerSecond)

  // Take the fastest remaining moment, skip anything too close to it, repeat.
  const order = smooth
    .map((v, i) => ({ v, i }))
    .filter((p) => p.v !== null && p.v >= fastest * MIN_SWING_FRACTION &&
      p.v >= (smooth[p.i - 1] ?? -Infinity) && p.v >= (smooth[p.i + 1] ?? -Infinity))
    .sort((a, b) => b.v - a.v)
  const peaks = []
  for (const p of order) {
    if (peaks.every((q) => Math.abs(q - p.i) >= separation)) peaks.push(p.i)
  }
  peaks.sort((a, b) => a - b)

  const before = Math.round(SWING_BEFORE_SECONDS * framesPerSecond)
  const after = Math.round(SWING_AFTER_SECONDS * framesPerSecond)
  return peaks.map((peak, k) => {
    // Neighboring swings split the frames between them at the midpoint.
    const prevLimit = k > 0 ? Math.floor((peaks[k - 1] + peak) / 2) + 1 : 0
    const nextLimit = k < peaks.length - 1 ? Math.floor((peak + peaks[k + 1]) / 2) : frames.length - 1
    return {
      peakIndex: peak,
      startIndex: Math.max(prevLimit, peak - before),
      endIndex: Math.min(nextLimit, peak + after),
    }
  })
}

/**
 * Speed and direction of the swing.
 *
 * options.slowMotion: how many times slower than real life the clip plays
 *   (1 = normal, 4 = quarter-speed slow motion). Speeds are scaled by this.
 * options.contactIndex: a contact frame the player chose by hand. Without
 *   it, the fastest frame is used.
 * options.swing: { startIndex, endIndex } from findSwings, to measure only
 *   that swing. Without it, the whole clip is used.
 *
 * Returns null if the wrist was not tracked well enough. Otherwise:
 * - wristSpeedMph: the hitting wrist's top speed. The racket head moves
 *   faster than the wrist, so this is "swing speed," not ball speed.
 * - fastestIndex: the frame where the wrist is fastest. In a groundstroke
 *   that is just after contact, early in the follow-through.
 * - contactIndex / contactTime / contactIsManual: the frame used as contact.
 * - pathAngle: the direction the wrist travels around contact, in degrees.
 *   Positive means low to high (topspin), negative means high to low (slice).
 * - pathType: 'topspin', 'flat' or 'slice', from pathAngle.
 * - speeds: wrist speed in mph for every frame (null where unknown).
 */
export function swingMotion(frames, handedness, fps, options = {}) {
  const slowMotion = options.slowMotion ?? 1
  const { velocities, speeds } = wristSpeeds(frames, handedness, fps, slowMotion)
  const first = options.swing?.startIndex ?? 0
  const last = options.swing?.endIndex ?? frames.length - 1

  // The stroke is the hand's longest sweep in one direction. A recovery move
  // or a tracking glitch can be just as fast but goes a short way, and the
  // take-back's racket drop moves down rather than through. So among the
  // fast moments, take the one with the biggest sweep around it, measured in
  // the image (more accurate than the model's depth).
  const fastest = Math.max(...speeds.slice(first, last + 1).filter((v) => v !== null), -Infinity)
  if (!Number.isFinite(fastest)) return null
  const sweepReach = Math.max(1, Math.round(SWEEP_SECONDS * fps * slowMotion))
  const image = imageHandTrack(frames, handedness)
  let fastestIndex = -1
  let bestSweep = -Infinity
  for (let i = first; i <= last; i++) {
    const v = speeds[i]
    if (v === null || v < fastest * CONTACT_MIN_FRACTION) continue
    if (!(v >= (speeds[i - 1] ?? -Infinity) && v >= (speeds[i + 1] ?? -Infinity))) continue
    const a = image[Math.max(first, i - sweepReach)] ?? nearestTracked(image, i - sweepReach, i)
    const b = image[Math.min(last, i + sweepReach)] ?? nearestTracked(image, i + sweepReach, i)
    const sweep = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0
    if (sweep > bestSweep) { bestSweep = sweep; fastestIndex = i }
  }
  if (fastestIndex === -1) return null

  const manual =
    Number.isInteger(options.contactIndex) &&
    options.contactIndex >= first &&
    options.contactIndex <= last
  const contactIndex = manual ? options.contactIndex : fastestIndex

  // Average the wrist's direction over a short time around contact.
  const reach = Math.max(1, Math.round(PATH_WINDOW_SECONDS * fps * slowMotion))
  const around = velocities
    .slice(Math.max(0, contactIndex - reach), contactIndex + reach + 1)
    .filter(Boolean)

  let pathAngle = null
  let pathType = null
  if (around.length > 0) {
    const avg = (k) => around.reduce((s, v) => s + v[k], 0) / around.length
    // World y points down, so "up" is -y.
    const up = -avg('y')
    const across = Math.hypot(avg('x'), avg('z'))
    pathAngle = (Math.atan2(up, across) * 180) / Math.PI
    pathType = 'flat'
    if (pathAngle >= TOPSPIN_MIN_ANGLE) pathType = 'topspin'
    else if (pathAngle <= SLICE_MAX_ANGLE) pathType = 'slice'
  }

  return {
    wristSpeedMph: peakBetweenFrames(speeds, fastestIndex),
    fastestIndex,
    contactIndex,
    contactTime: frames[contactIndex].time,
    contactIsManual: Boolean(manual),
    pathAngle,
    pathType,
    speeds,
  }
}
