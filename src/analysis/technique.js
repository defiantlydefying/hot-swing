import { isReliable, jointAngle, LM, sideJoints } from './angles'

// Technique measurements for one swing, chosen because research ties them to
// better groundstrokes:
// - Body turn: faster trunk rotation goes with faster racket and shoulder
//   speed (Landlinger et al. 2010). The order of the hip, shoulder and hand
//   peaks also matters, but from one camera those peaks land within a frame
//   or two of each other, so the order is not reliable enough to score.
// - Leg drive: better players straighten their knees faster toward contact,
//   rather than simply bending lower.
// - Contact in front: meeting the ball ahead of the body.
// The swing path (low to high) comes from swingMotion.

// Positions and angles are averaged over this much real time to steady jitter.
const SMOOTHING_SECONDS = 0.05
// How far around contact the legs are searched for their peak.
const LEG_BEFORE_SECONDS = 0.5
const LEG_AFTER_SECONDS = 0.05
// Faster than these is a tracking glitch, not a body (degrees per second).
const MAX_REAL_TURN_DPS = 2500
const MAX_REAL_KNEE_DPS = 1500
// The hitting zone, for the hand's direction and furthest reach: from this
// long before contact to ZONE_AFTER_SECONDS after it.
const FORWARD_SWING_SECONDS = 0.2
const ZONE_AFTER_SECONDS = 0.1
// The furthest reach is searched from this long before contact.
const REACH_BEFORE_SECONDS = 0.1

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 })

// Which way a line between two points faces, seen from above (degrees).
const heading = (a, b) => (Math.atan2(b.z - a.z, b.x - a.x) * 180) / Math.PI

// Average each value with its neighbors within `reach` frames, skipping nulls.
function smooth(values, reach) {
  return values.map((v, i) => {
    if (v === null) return null
    const near = values.slice(Math.max(0, i - reach), i + reach + 1).filter((x) => x !== null)
    return near.reduce((s, x) => s + x, 0) / near.length
  })
}

// Remove 360° jumps, so a turn through ±180° stays continuous.
function unwrap(angles) {
  let offset = 0
  let previous = null
  return angles.map((a) => {
    if (a === null) return null
    if (previous !== null) {
      const step = a + offset - previous
      if (step > 180) offset -= 360
      else if (step < -180) offset += 360
    }
    previous = a + offset
    return previous
  })
}

// Rate of change per real-time second, from the frames on either side.
function rate(values, realFps, limit) {
  return values.map((_, i) => {
    const a = values[i - 1]
    const b = values[i + 1]
    if (a === null || a === undefined || b === null || b === undefined) return null
    const r = ((b - a) * realFps) / 2
    return Math.abs(r) > limit ? null : r
  })
}

// The index of the largest value within [from, to], or -1.
function peakIndex(values, from, to) {
  let best = -1
  for (let i = Math.max(0, from); i <= Math.min(values.length - 1, to); i++) {
    if (values[i] !== null && (best === -1 || values[i] > values[best])) best = i
  }
  return best
}

// How fast the shoulders turn, in degrees per real second (signed: the
// direction depends on the camera and the stroke).
function shoulderTurnSpeeds(frames, realFps, reach) {
  const headings = frames.map((f) =>
    isReliable(f, LM.LEFT_SHOULDER) && isReliable(f, LM.RIGHT_SHOULDER)
      ? heading(f.worldLandmarks[LM.LEFT_SHOULDER], f.worldLandmarks[LM.RIGHT_SHOULDER])
      : null,
  )
  return rate(smooth(unwrap(headings), reach), realFps, MAX_REAL_TURN_DPS)
}

// How fast each knee straightens, in degrees per real second (positive = straightening).
function kneeExtension(frames, realFps, reach) {
  const knee = (hip, kneeJoint, ankle) =>
    rate(
      smooth(
        frames.map((f) =>
          [hip, kneeJoint, ankle].every((p) => isReliable(f, p))
            ? jointAngle(f.worldLandmarks[hip], f.worldLandmarks[kneeJoint], f.worldLandmarks[ankle])
            : null,
        ),
        reach,
      ),
      realFps,
      MAX_REAL_KNEE_DPS,
    )
  const left = knee(LM.LEFT_HIP, LM.LEFT_KNEE, LM.LEFT_ANKLE)
  const right = knee(LM.RIGHT_HIP, LM.RIGHT_KNEE, LM.RIGHT_ANKLE)
  return left.map((l, i) => {
    const r = right[i]
    if (l === null) return r
    if (r === null) return l
    return Math.max(l, r)
  })
}

/**
 * The shoulders' turn toward the shot for one swing. The forward swing is the
 * fastest turn in the swing (faster than the take-back), so its direction
 * tells which way is "toward the shot".
 *
 * Returns { turns, sign, peakIndex }: per-frame signed turn speeds (degrees
 * per real second), the forward direction (+1 or -1), and the frame where the
 * forward turn is fastest (-1 if the shoulders were never tracked). Contact
 * happens close to that frame, so it anchors the search for contact.
 */
export function forwardTurn(frames, fps, { swing, slowMotion = 1 } = {}) {
  const realFps = fps * slowMotion
  const reach = Math.max(1, Math.round((SMOOTHING_SECONDS * realFps) / 2))
  const turns = shoulderTurnSpeeds(frames, realFps, reach)
  const first = swing?.startIndex ?? 0
  const last = swing?.endIndex ?? frames.length - 1
  let peakIndex = -1
  for (let i = first; i <= last; i++) {
    if (turns[i] !== null && (peakIndex === -1 || Math.abs(turns[i]) > Math.abs(turns[peakIndex]))) peakIndex = i
  }
  const sign = peakIndex !== -1 && turns[peakIndex] < 0 ? -1 : 1
  return { turns, sign, peakIndex }
}

/**
 * Technique measurements for one swing.
 *
 * frames: the clip's frames; swing: { startIndex, endIndex } from findSwings;
 * motion: swingMotion's result for that swing (contact and fastest frames).
 *
 * Returns null without motion. Otherwise any value can be null when the body
 * points it needs were not tracked:
 * - turnSpeed: the shoulders' fastest turn toward the shot (degrees/second).
 * - legDrive: the fastest knee straightening before contact (degrees/second).
 * - contactFront: how far ahead of the hips the hand reaches through the
 *   hitting zone, in the direction of the swing, in torso lengths.
 * - coverage: share of the swing's frames each measurement could use.
 */
export function swingTechnique(frames, handedness, fps, { swing, motion, slowMotion = 1 } = {}) {
  if (!motion) return null
  const realFps = fps * slowMotion
  const reach = Math.max(1, Math.round((SMOOTHING_SECONDS * fps * slowMotion) / 2))
  const contact = motion.contactIndex
  const first = swing?.startIndex ?? 0
  const last = swing?.endIndex ?? frames.length - 1
  const framesFor = (seconds) => Math.round(seconds * fps * slowMotion)
  const span = last - first + 1

  // Body turn: the shoulders' fastest turn toward the shot.
  const { turns, sign, peakIndex: turnPeak } = forwardTurn(frames, fps, { swing, slowMotion })
  const turnSpeed = turnPeak === -1 ? null : Math.max(0, turns[turnPeak] * sign)

  // Leg drive: the fastest knee straightening in the run-up to contact.
  const extension = kneeExtension(frames, realFps, reach)
  const legPeak = peakIndex(
    extension,
    Math.max(first, contact - framesFor(LEG_BEFORE_SECONDS)),
    Math.min(last, contact + framesFor(LEG_AFTER_SECONDS)),
  )
  const legDrive = legPeak === -1 ? null : Math.max(0, extension[legPeak])

  // Contact in front: how far ahead of the hips the hand reaches through
  // the hitting zone. The hand moves about a third of a torso length per
  // frame at contact, so a single "contact frame" (itself an estimate) would
  // make this jump around; the furthest reach around contact does not.
  const { wrist } = sideJoints(handedness)
  const bodyPoints = [LM.LEFT_HIP, LM.RIGHT_HIP, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, wrist]
  const tracked = (i) => frames[i] && bodyPoints.every((p) => isReliable(frames[i], p))
  // "Forward" is the hand's overall direction through the hitting zone.
  const zoneFrom = Math.max(first, contact - framesFor(FORWARD_SWING_SECONDS))
  const zoneTo = Math.min(last, contact + framesFor(ZONE_AFTER_SECONDS))
  let dx = 0
  let dz = 0
  for (let i = zoneFrom; i < zoneTo; i++) {
    if (!isReliable(frames[i], wrist) || !isReliable(frames[i + 1], wrist)) continue
    dx += frames[i + 1].worldLandmarks[wrist].x - frames[i].worldLandmarks[wrist].x
    dz += frames[i + 1].worldLandmarks[wrist].z - frames[i].worldLandmarks[wrist].z
  }
  const size = Math.hypot(dx, dz)
  let contactFront = null
  let reachFrames = 0
  if (size > 1e-6) {
    for (let i = Math.max(first, contact - framesFor(REACH_BEFORE_SECONDS)); i <= zoneTo; i++) {
      if (!tracked(i)) continue
      const w = frames[i].worldLandmarks
      const hips = mid(w[LM.LEFT_HIP], w[LM.RIGHT_HIP])
      const shoulders = mid(w[LM.LEFT_SHOULDER], w[LM.RIGHT_SHOULDER])
      const torso = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y, shoulders.z - hips.z)
      if (torso < 1e-6) continue
      const ahead = ((w[wrist].x - hips.x) * dx + (w[wrist].z - hips.z) * dz) / size / torso
      reachFrames++
      if (contactFront === null || ahead > contactFront) contactFront = ahead
    }
  }

  const share = (values) => values.slice(first, last + 1).filter((v) => v !== null).length / span
  return {
    turnSpeed,
    // Which way the shoulders turned toward the shot, seen from above (+1 or -1).
    turnDirection: sign,
    legDrive,
    contactFront,
    coverage: {
      turn: share(turns),
      legs: share(extension),
      contact: Math.min(1, reachFrames / Math.max(1, framesFor(REACH_BEFORE_SECONDS + ZONE_AFTER_SECONDS))),
    },
  }
}
