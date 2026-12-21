import { isReliable, sideJoints } from '../analysis/angles'

// Keep the same amount of real action visible at any frame rate or clip speed.
export function motionTrail(frames, index, handedness, slowMotion = 1) {
  const frame = frames[index]
  if (!frame) return []
  const cutoff = frame.time - 0.65 * slowMotion
  let first = index
  while (first > 0 && frames[first - 1].time >= cutoff) first--
  const { wrist } = sideJoints(handedness)
  const trail = frames.slice(first, index + 1)
  const stride = Math.max(1, Math.ceil(trail.length / 100))
  const points = []
  for (let i = 0; i < trail.length; i += stride) {
    const group = trail.slice(i, i + stride)
    // Never connect a line across missing / hidden wrist positions.
    points.push(group.every((item) => isReliable(item, wrist)) ? group[group.length - 1].landmarks[wrist] : null)
  }
  return points
}

export function drawMotionTrail(ctx, { frames, index, handedness, slowMotion, scale = 1 }) {
  const points = motionTrail(frames, index, handedness, slowMotion)
  const { width, height } = ctx.canvas
  const unit = Math.min(scale, width / 260)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // A dark outline separates the trail from a bright court; the broad warm
  // stroke and hot center make the trajectory the main visual in the replay.
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]
      const b = points[i]
      if (!a || !b) continue
      const u = i / (points.length - 1)
      ctx.lineWidth = unit * (layer === 0 ? 10 : layer === 1 ? 7 : 2.8)
      ctx.strokeStyle = layer === 0 ? `rgba(8, 20, 28, ${0.15 + u * 0.4})`
        : layer === 1 ? `rgba(255, 136, 64, ${0.15 + u * 0.65})`
          : `hsla(${25 + u * 22}, 100%, ${62 + u * 23}%, ${0.3 + u * 0.7})`
      ctx.beginPath()
      ctx.moveTo(a.x * width, a.y * height)
      ctx.lineTo(b.x * width, b.y * height)
      ctx.stroke()
    }
  }
  const head = points[points.length - 1]
  if (head) {
    ctx.beginPath()
    ctx.arc(head.x * width, head.y * height, unit * 4, 0, Math.PI * 2)
    ctx.fillStyle = '#fff6cc'
    ctx.fill()
  }
  ctx.restore()
}
