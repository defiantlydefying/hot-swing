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

/**
 * A few basic measurements for one frame, from world landmarks (meters).
 * These are raw numbers, not a score.
 */
export function frameMetrics(world, handedness) {
  if (!world) return null
  const j = sideJoints(handedness)

  // How far the shoulders have turned compared to the hips, seen from above.
  let separation =
    headingFromAbove(world[LM.LEFT_SHOULDER], world[LM.RIGHT_SHOULDER]) -
    headingFromAbove(world[LM.LEFT_HIP], world[LM.RIGHT_HIP])
  separation = ((separation + 540) % 360) - 180

  const torso = length(sub(world[j.shoulder], world[j.hip]))

  return {
    elbowAngle: jointAngle(world[j.shoulder], world[j.elbow], world[j.wrist]),
    kneeAngle: jointAngle(world[j.hip], world[j.knee], world[j.ankle]),
    // Positive when the wrist is above the shoulder, in torso lengths.
    // (World y points down, so shoulder.y - wrist.y is "height above".)
    wristAboveShoulder: (world[j.shoulder].y - world[j.wrist].y) / torso,
    shoulderHipSeparation: separation,
  }
}
