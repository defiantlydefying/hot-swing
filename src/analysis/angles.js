// MediaPipe Pose landmark indices. "Left" and "right" are the player's own
// left and right, not the left and right of the screen.
// Full list: https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
export const LM = {
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
}

// The joints on the hitting side, for a right- or left-handed player.
export function sideJoints(handedness) {
  const s = handedness === 'left' ? 'LEFT' : 'RIGHT'
  return {
    shoulder: LM[`${s}_SHOULDER`],
    elbow: LM[`${s}_ELBOW`],
    wrist: LM[`${s}_WRIST`],
    hip: LM[`${s}_HIP`],
    knee: LM[`${s}_KNEE`],
    ankle: LM[`${s}_ANKLE`],
  }
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }
}

function length(v) {
  return Math.hypot(v.x, v.y, v.z)
}

// The angle at point b (in degrees) formed by a-b-c. 180 means a straight line.
export function jointAngle(a, b, c) {
  const ba = sub(a, b)
  const bc = sub(c, b)
  const cos = (ba.x * bc.x + ba.y * bc.y + ba.z * bc.z) / (length(ba) * length(bc))
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI
}

// Which way a line between two points faces, seen from above (degrees).
function headingFromAbove(a, b) {
  return (Math.atan2(b.z - a.z, b.x - a.x) * 180) / Math.PI
}

// Body points the model is less sure about than this are not used.
export const MIN_VISIBILITY = 0.5

/**
 * Whether a body point in this frame can be trusted: the model is confident
 * about it, and it is inside the video (the model guesses where points
 * outside the frame would be, and those guesses are often wrong).
 */
export function isReliable(frame, index) {
  const world = frame?.worldLandmarks?.[index]
  const image = frame?.landmarks?.[index]
  if (!world || !image) return false
  if ((world.visibility ?? 1) < MIN_VISIBILITY) return false
  return image.x >= 0 && image.x <= 1 && image.y >= 0 && image.y <= 1
}

/**
 * A few basic measurements for one frame, from world landmarks (meters).
 * These are raw numbers, not a score. A measurement is null when any body
 * point it needs is not reliable in this frame.
 */
export function frameMetrics(frame, handedness) {
  const world = frame?.worldLandmarks
  if (!world) return null
  const j = sideJoints(handedness)
  const ok = (...points) => points.every((p) => isReliable(frame, p))

  // How far the shoulders have turned compared to the hips, seen from above.
  let separation = null
  if (ok(LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP)) {
    separation =
      headingFromAbove(world[LM.LEFT_SHOULDER], world[LM.RIGHT_SHOULDER]) -
      headingFromAbove(world[LM.LEFT_HIP], world[LM.RIGHT_HIP])
    separation = ((separation + 540) % 360) - 180
  }

  let wristAboveShoulder = null
  if (ok(j.shoulder, j.hip, j.wrist)) {
    const torso = length(sub(world[j.shoulder], world[j.hip]))
    // In torso lengths. World y points down, so shoulder.y - wrist.y is "height above".
    wristAboveShoulder = (world[j.shoulder].y - world[j.wrist].y) / torso
  }

  return {
    elbowAngle: ok(j.shoulder, j.elbow, j.wrist)
      ? jointAngle(world[j.shoulder], world[j.elbow], world[j.wrist])
      : null,
    kneeAngle: ok(j.hip, j.knee, j.ankle)
      ? jointAngle(world[j.hip], world[j.knee], world[j.ankle])
      : null,
    wristAboveShoulder,
    shoulderHipSeparation: separation,
  }
}
