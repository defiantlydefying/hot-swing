import { isReliable, LM, sideJoints } from './angles'

// Racket speed from the racket boxes found during analysis.
//
// The detector's box is too jittery to track the racket head directly, and
// near contact, where the racket is a blur, it finds the racket only in
// about every other frame. So the box is used only for the racket's
// direction from the hand (toward the box's far corner). That direction
// changes smoothly, so short gaps are filled in between frames. The sweet
// spot is then placed a fixed distance along it from the hand.
//
// Measured in the image (side-on view), so motion toward or away from the
// camera is not counted, and speeds read low for other camera angles.

// Distance from the hitting hand to the racket's sweet spot, in meters
// (a 68.5 cm racket held near the end of the grip).
export const SWEET_SPOT_METERS = 0.47
// From the hand to the racket's tip, in meters, for drawing it.
const TIP_METERS = 0.58
const MPS_TO_MPH = 2.23694
// A box counts as the held racket only if it reaches within this distance of
// the hand, and stretches at least this far from it (meters).
const MAX_HAND_GAP_METERS = 0.15
const MIN_RACKET_REACH_METERS = 0.25
// Gaps in the racket's direction up to this long (real time) are filled in.
const MAX_GAP_SECONDS = 0.07
// The racket's peak speed is taken within this time of contact (real time).
const CONTACT_WINDOW_SECONDS = 0.1
// The racket must be followed through at least this share of that window.
export const MIN_RACKET_COVERAGE = 0.5
// Faster than this (sweet spot, m/s) is a glitch: top pros reach about 45.
const MAX_REAL_RACKET_MPS = 55

/**
 * Peak racket (sweet spot) speed around contact for one swing.
 *
 * frames: analyzed frames with `rackets` boxes; motion: swingMotion's result.
 * Returns { speedMph, coverage, tips } or null without motion. speedMph is
 * null when the racket was followed through too little of the hitting zone.
 * tips holds where the racket's tip is estimated to be ({ x, y } from 0 to 1
 * across the video, like landmarks) for each frame where it is known, for
 * drawing the racket on the replay.
 */
export function racketSpeed(frames, handedness, fps, { motion, slowMotion = 1 } = {}) {
  if (!motion) return null
  const { wrist } = sideJoints(handedness)
  const realFps = fps * slowMotion
  const n = frames.length

  // Image positions in meters: torso length in the world over torso length
  // in the image gives the scale for each frame.
  const scaleOf = (f) => {
    const ratio = Number.isFinite(f.aspectRatio) ? f.aspectRatio : 1
    if (![LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP].every((p) => isReliable(f, p))) return null
    const mid = (pts, i, j) => ({ x: (pts[i].x + pts[j].x) / 2, y: (pts[i].y + pts[j].y) / 2, z: ((pts[i].z ?? 0) + (pts[j].z ?? 0)) / 2 })
    const wTop = mid(f.worldLandmarks, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER)
    const wBottom = mid(f.worldLandmarks, LM.LEFT_HIP, LM.RIGHT_HIP)
    const iTop = mid(f.landmarks, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER)
    const iBottom = mid(f.landmarks, LM.LEFT_HIP, LM.RIGHT_HIP)
    const world = Math.hypot(wTop.x - wBottom.x, wTop.y - wBottom.y, wTop.z - wBottom.z)
    const image = Math.hypot((iTop.x - iBottom.x) * ratio, iTop.y - iBottom.y)
    return image > 1e-4 ? world / image : null
  }

  const hands = frames.map((f) => {
    if (!isReliable(f, wrist)) return null
    const scale = scaleOf(f)
    if (!scale) return null
    const ratio = Number.isFinite(f.aspectRatio) ? f.aspectRatio : 1
    return { x: f.landmarks[wrist].x * ratio * scale, y: f.landmarks[wrist].y * scale, scale, ratio }
  })

  // The held racket's direction from the hand, where a box was found.
  const raw = frames.map((f, i) => {
    const hand = hands[i]
    if (!hand || !f.rackets?.length) return null
    let best = null
    for (const box of f.rackets) {
      const x0 = box.x0 * hand.ratio * hand.scale
      const x1 = box.x1 * hand.ratio * hand.scale
      const y0 = box.y0 * hand.scale
      const y1 = box.y1 * hand.scale
      const gap = Math.hypot(Math.max(x0 - hand.x, 0, hand.x - x1), Math.max(y0 - hand.y, 0, hand.y - y1))
      if (gap > MAX_HAND_GAP_METERS) continue
      const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]
      const far = corners.reduce((a, b) =>
        Math.hypot(b[0] - hand.x, b[1] - hand.y) > Math.hypot(a[0] - hand.x, a[1] - hand.y) ? b : a)
      if (Math.hypot(far[0] - hand.x, far[1] - hand.y) < MIN_RACKET_REACH_METERS) continue
      if (!best || box.score > best.score) best = { score: box.score, angle: Math.atan2(far[1] - hand.y, far[0] - hand.x) }
    }
    return best ? best.angle : null
  })

  // Unwrap, then fill short gaps by interpolating the angle.
  const known = raw.flatMap((a, i) => (a === null ? [] : [i]))
  const directions = new Array(n).fill(null)
  if (known.length > 0) {
    const unwrapped = new Map([[known[0], raw[known[0]]]])
    for (let k = 1; k < known.length; k++) {
      const a = known[k - 1]
      const b = known[k]
      const step = Math.atan2(Math.sin(raw[b] - raw[a]), Math.cos(raw[b] - raw[a]))
      unwrapped.set(b, unwrapped.get(a) + step)
    }
    directions[known[0]] = unwrapped.get(known[0])
    const maxGap = Math.max(1, Math.round(MAX_GAP_SECONDS * realFps))
    for (let k = 1; k < known.length; k++) {
      const a = known[k - 1]
      const b = known[k]
      if (b - a > maxGap) {
        directions[b] = unwrapped.get(b)
        continue
      }
      for (let i = a; i <= b; i++) {
        directions[i] = unwrapped.get(a) + ((unwrapped.get(b) - unwrapped.get(a)) * (i - a)) / (b - a)
      }
    }
  }
  // Average each direction with its neighbors to steady the box jitter.
  const steady = directions.map((d, i) => {
    if (d === null) return null
    const near = [directions[i - 1], d, directions[i + 1]].filter((v) => v !== null && v !== undefined)
    return near.reduce((s, v) => s + v, 0) / near.length
  })

  const sweet = steady.map((d, i) =>
    d === null || !hands[i] ? null : { x: hands[i].x + SWEET_SPOT_METERS * Math.cos(d), y: hands[i].y + SWEET_SPOT_METERS * Math.sin(d) })

  // Peak sweet-spot speed near contact.
  const contact = motion.contactIndex
  const reach = Math.max(1, Math.round(CONTACT_WINDOW_SECONDS * realFps))
  const speeds = []
  let followed = 0
  for (let i = Math.max(1, contact - reach); i <= Math.min(n - 2, contact + reach); i++) {
    if (sweet[i]) followed++
    const a = sweet[i - 1]
    const b = sweet[i + 1]
    if (!a || !b) continue
    const dt = (frames[i + 1].time - frames[i - 1].time) / slowMotion
    if (dt <= 0) continue
    const mps = Math.hypot(b.x - a.x, b.y - a.y) / dt
    if (mps <= MAX_REAL_RACKET_MPS) speeds.push(mps)
  }
  // The second-fastest frame: one jittery box can make a single frame spike,
  // while the real peak lasts at least two.
  speeds.sort((a, b) => b - a)
  const peak = speeds.length >= 2 ? speeds[1] : null
  const coverage = followed / (2 * reach + 1)
  const tips = steady.map((d, i) => {
    const hand = hands[i]
    if (d === null || !hand) return null
    return {
      x: (hand.x + TIP_METERS * Math.cos(d)) / hand.scale / hand.ratio,
      y: (hand.y + TIP_METERS * Math.sin(d)) / hand.scale,
    }
  })
  return {
    speedMph: coverage >= MIN_RACKET_COVERAGE && peak !== null ? peak * MPS_TO_MPH : null,
    coverage,
    tips,
  }
}
