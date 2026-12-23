import { isReliable, sideJoints } from '../analysis/angles'

const INK = '#eaf5ef'
const LIME = '#c8f560'
const ICE = '#8fbdb7'
const FIRE = '#ffad70'
const PANEL = 'rgba(6, 15, 18, 0.78)'

export function swingPhase(time, motion, slowMotion = 1) {
  if (!motion) return null
  const offset = (time - motion.contactTime) / slowMotion
  if (Math.abs(offset) <= 0.065) return motion.contactIsManual ? 'CONTACT' : 'PEAK SPEED'
  return offset < 0 ? 'LOAD UP' : 'FOLLOW THROUGH'
}

export function drawArcadeOverlay(ctx, { frame, handedness, motion, summary, score, slowMotion, swingNumber, racketTip = null, scale = 1, reducedMotion = false }) {
  if (!frame) return
  const { width, height } = ctx.canvas
  const j = sideJoints(handedness)
  const unit = Math.min(scale, width / 300)
  const px = (value) => value * unit
  const compact = width / unit < 500
  const point = (index) => ({ x: frame.landmarks[index].x * width, y: frame.landmarks[index].y * height })
  const phase = swingPhase(frame.time, motion, slowMotion)
  const atContact = phase === 'CONTACT' || phase === 'PEAK SPEED'
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.textBaseline = 'middle'

  // Fine viewfinder brackets frame the action without laying a grid over it.
  ctx.strokeStyle = 'rgba(159, 206, 185, 0.5)'
  ctx.lineWidth = px(1)
  for (const [x, y, dx, dy] of [[6, 6, 1, 1], [width / unit - 6, 6, -1, 1], [6, height / unit - 6, 1, -1], [width / unit - 6, height / unit - 6, -1, -1]]) {
    ctx.beginPath()
    ctx.moveTo(px(x), px(y + dy * 13))
    ctx.lineTo(px(x), px(y))
    ctx.lineTo(px(x + dx * 13), px(y))
    ctx.stroke()
  }

  // A fixed telemetry card shows the selected swing's summary, not jittering
  // frame values. Labels explicitly distinguish extrema from current angles.
  const left = px(14)
  const top = px(14)
  const panelWidth = px(compact ? 96 : 142)
  const panelHeight = px(compact ? 72 : 99)
  ctx.fillStyle = PANEL
  ctx.fillRect(left, top, panelWidth, panelHeight)
  ctx.strokeStyle = 'rgba(159, 206, 185, 0.28)'
  ctx.strokeRect(left, top, panelWidth, panelHeight)
  ctx.font = `600 ${px(compact ? 6.5 : 8)}px ui-monospace, monospace`
  ctx.fillStyle = ICE
  ctx.fillText(`SWING ${String(swingNumber).padStart(2, '0')} / STATS`, left + px(10), top + px(12))
  let rowY = top + px(compact ? 27 : 34)
  const fmt = (value, unit) => Number.isFinite(value) ? `${Math.round(value)}${unit}` : '–'
  // Measured from enough frames to trust (the score uses the same rule).
  const seen = (key) => (summary?.metricCoverage?.[key] ?? 0) >= 0.5
  const rows = [
    ['BODY TURN', seen('turn') ? fmt(summary?.technique?.turnSpeed, '°/s') : '–', LIME],
    ['LEG DRIVE', seen('legs') ? fmt(summary?.technique?.legDrive, '°/s') : '–', ICE],
    Number.isFinite(summary?.racket?.speedMph)
      ? ['RACKET SPEED', fmt(summary.racket.speedMph, ''), FIRE]
      : ['HAND SPEED', fmt(motion?.wristSpeedMph, ''), FIRE],
  ]
  for (const [label, value, color] of rows) {
    ctx.font = `500 ${px(compact ? 6 : 8)}px ui-monospace, monospace`
    ctx.fillStyle = ICE
    ctx.fillText(label, left + px(10), rowY)
    ctx.textAlign = 'right'
    ctx.fillStyle = color
    ctx.font = `600 ${px(compact ? 10 : 12)}px ui-monospace, monospace`
    ctx.fillText(value, left + panelWidth - px(10), rowY)
    ctx.textAlign = 'left'
    rowY += px(compact ? 14 : 22)
  }
  ctx.font = `500 ${px(compact ? 5.5 : 7)}px ui-monospace, monospace`
  ctx.fillStyle = ICE
  ctx.fillText('SPEEDS IN MPH', left + px(10), top + panelHeight - px(7))

  // The swing's style score gets its own large badge in the bottom corner.
  // A dash means tracking was too patchy to score this swing; "rough" means
  // it was scored from partial tracking.
  const hasScore = Number.isFinite(score?.total)
  const rough = hasScore && score.confidence === 'low'
  const badgeWidth = px(compact ? 70 : 96)
  const badgeHeight = px(compact ? 46 : 62)
  const badgeX = width - badgeWidth - px(14)
  const badgeY = height - badgeHeight - px(14)
  ctx.fillStyle = PANEL
  ctx.fillRect(badgeX, badgeY, badgeWidth, badgeHeight)
  ctx.strokeStyle = hasScore ? 'rgba(200, 245, 96, 0.6)' : 'rgba(159, 206, 185, 0.28)'
  ctx.strokeRect(badgeX, badgeY, badgeWidth, badgeHeight)
  ctx.font = `600 ${px(compact ? 6 : 7.5)}px ui-monospace, monospace`
  ctx.fillStyle = ICE
  ctx.fillText('STYLE', badgeX + px(8), badgeY + px(compact ? 9 : 11))
  ctx.textAlign = 'right'
  if (rough) ctx.fillStyle = '#ffb36b'
  ctx.fillText(rough ? 'ROUGH' : '/100', badgeX + badgeWidth - px(8), badgeY + px(compact ? 9 : 11))
  ctx.fillStyle = hasScore ? LIME : ICE
  ctx.font = `700 ${px(compact ? 24 : 34)}px ui-monospace, monospace`
  ctx.fillText(hasScore ? String(score.total) : '–', badgeX + badgeWidth - px(8), badgeY + badgeHeight - px(compact ? 15 : 20))
  ctx.textAlign = 'left'

  // Only the phase changes during playback; its chip has a fixed position.
  const phaseWidth = px(compact ? 97 : 142)
  const phaseX = width - phaseWidth - px(14)
  ctx.fillStyle = PANEL
  ctx.fillRect(phaseX, top, phaseWidth, px(25))
  ctx.strokeStyle = atContact ? FIRE : 'rgba(159, 206, 185, 0.28)'
  ctx.strokeRect(phaseX, top, phaseWidth, px(25))
  ctx.fillStyle = atContact ? FIRE : INK
  ctx.font = `600 ${px(compact ? 8 : 9)}px ui-monospace, monospace`
  ctx.fillText(phase ?? 'REPLAY', phaseX + px(10), top + px(13))

  if ([j.hip, j.knee, j.ankle].every((index) => isReliable(frame, index))) {
    const hip = point(j.hip)
    const knee = point(j.knee)
    const ankle = point(j.ankle)
    const start = Math.atan2(hip.y - knee.y, hip.x - knee.x)
    const end = Math.atan2(ankle.y - knee.y, ankle.x - knee.x)
    const delta = Math.atan2(Math.sin(end - start), Math.cos(end - start))
    ctx.strokeStyle = 'rgba(200, 245, 96, 0.8)'
    ctx.lineWidth = px(1.5)
    ctx.beginPath()
    ctx.arc(knee.x, knee.y, px(compact ? 13 : 18), start, start + delta, delta < 0)
    ctx.stroke()
  }
  // The racket as the speed measurement sees it: from the hand to the tip.
  if (racketTip && isReliable(frame, j.wrist)) {
    const wrist = point(j.wrist)
    ctx.strokeStyle = 'rgba(255, 173, 112, 0.9)'
    ctx.lineWidth = px(2.5)
    ctx.setLineDash([px(5), px(4)])
    ctx.beginPath()
    ctx.moveTo(wrist.x, wrist.y)
    ctx.lineTo(racketTip.x * width, racketTip.y * height)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = FIRE
    ctx.beginPath()
    ctx.arc(racketTip.x * width, racketTip.y * height, px(2.5), 0, Math.PI * 2)
    ctx.fill()
  }
  if (atContact && isReliable(frame, j.wrist)) {
    const wrist = point(j.wrist)
    const age = Math.abs((frame.time - motion.contactTime) / (slowMotion ?? 1)) / 0.065
    ctx.strokeStyle = FIRE
    ctx.lineWidth = px(1.5)
    ctx.beginPath()
    ctx.arc(wrist.x, wrist.y, px(reducedMotion ? 12 : 11 + age * 4), 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}
