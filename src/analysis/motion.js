import { sideJoints } from './angles'

const MPS_TO_MPH = 2.23694
// Body points the model is less sure about than this are skipped.
const MIN_VISIBILITY = 0.5
// How many frames on each side of contact to use when measuring the swing path.
const PATH_WINDOW = 3
// Swing path angles (degrees) that count as topspin or slice.
const TOPSPIN_MIN_ANGLE = 10
const SLICE_MAX_ANGLE = -5

/**
 * The hitting wrist's position in every frame, in meters (world landmarks),
 * or null where the wrist was not found or the model was unsure.
 * Positions are smoothed over 3 frames, because speeds come from
 * differences between frames and small jitter would otherwise look like speed.
 */
function wristTrack(frames, handedness) {
  const { wrist } = sideJoints(handedness)
  const raw = frames.map((f) => {
    const p = f.worldLandmarks?.[wrist]
    if (!p || (p.visibility ?? 1) < MIN_VISIBILITY) return null
    return { x: p.x, y: p.y, z: p.z }
  })

  return raw.map((p, i) => {
    if (!p) return null
    const neighbors = [raw[i - 1], p, raw[i + 1]].filter(Boolean)
    return {
      x: neighbors.reduce((s, q) => s + q.x, 0) / neighbors.length,
      y: neighbors.reduce((s, q) => s + q.y, 0) / neighbors.length,
      z: neighbors.reduce((s, q) => s + q.z, 0) / neighbors.length,
    }
  })
}

/**
 * Wrist velocity in meters per second at every frame (null where unknown).
 * Uses the frames on either side, so a frame needs both neighbors.
 */
function wristVelocities(track, fps) {
  return track.map((_, i) => {
    const before = track[i - 1]
    const after = track[i + 1]
    if (!before || !after) return null
    const dt = 2 / fps
    return {
      x: (after.x - before.x) / dt,
      y: (after.y - before.y) / dt,
      z: (after.z - before.z) / dt,
    }
  })
}

const speedOf = (v) => Math.hypot(v.x, v.y, v.z)

/**
 * Speed and direction of the swing.
 *
 * - wristSpeedMph: the hitting wrist's top speed. The racket head moves
 *   faster than the wrist, so this is "swing speed," not ball speed.
 *   At 30 frames per second the true peak falls between frames, so this
 *   reads low. Compare swings filmed the same way rather than trusting the
 *   exact number.
 * - contactIndex: the frame where the wrist is fastest. In a groundstroke
 *   that is just after contact, early in the follow-through (about 0.1 s
 *   after contact on a test forehand).
 * - pathAngle: the direction the wrist travels around contact, in degrees.
 *   Positive means low to high (topspin), negative means high to low (slice).
 * - pathType: 'topspin', 'flat' or 'slice', from pathAngle.
 * - speeds: wrist speed in mph for every frame (null where unknown).
 *
 * Returns null if the wrist was not tracked well enough.
 */
export function swingMotion(frames, handedness, fps) {
  const track = wristTrack(frames, handedness)
  const velocities = wristVelocities(track, fps)
  const speeds = velocities.map((v) => (v ? speedOf(v) * MPS_TO_MPH : null))

  let contactIndex = -1
  speeds.forEach((s, i) => {
    if (s !== null && (contactIndex === -1 || s > speeds[contactIndex])) contactIndex = i
  })
  if (contactIndex === -1) return null

  // Average the wrist's direction over a few frames around contact.
  const around = velocities
    .slice(Math.max(0, contactIndex - PATH_WINDOW), contactIndex + PATH_WINDOW + 1)
    .filter(Boolean)
  const avg = {
    x: around.reduce((s, v) => s + v.x, 0) / around.length,
    y: around.reduce((s, v) => s + v.y, 0) / around.length,
    z: around.reduce((s, v) => s + v.z, 0) / around.length,
  }
  // World y points down, so "up" is -y.
  const up = -avg.y
  const across = Math.hypot(avg.x, avg.z)
  const pathAngle = (Math.atan2(up, across) * 180) / Math.PI

  let pathType = 'flat'
  if (pathAngle >= TOPSPIN_MIN_ANGLE) pathType = 'topspin'
  else if (pathAngle <= SLICE_MAX_ANGLE) pathType = 'slice'

  return {
    wristSpeedMph: speeds[contactIndex],
    contactIndex,
    contactTime: frames[contactIndex].time,
    pathAngle,
    pathType,
    speeds,
  }
}
