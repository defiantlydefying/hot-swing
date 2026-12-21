import { frameMetrics, isReliable, sideJoints } from './angles'
import { findSwings, swingMotion } from './motion'

// Below this share of frames with a trusted hitting arm, warn that numbers may be off.
const MIN_ARM_COVERAGE = 0.7

const minOf = (xs) => (xs.length ? Math.min(...xs) : null)
const maxOf = (xs) => (xs.length ? Math.max(...xs) : null)

/**
 * Summary numbers for a whole swing, built from every frame's metrics.
 * This is the raw material for the style score. Any value can be null if
 * the body points it needs were never reliable.
 *
 * options: slowMotion and contactIndex (see swingMotion), and which of the
 * frames' swings to summarize: nearTime picks the swing whose fastest moment
 * is closest to that time (in seconds), swingIndex picks by position
 * (default: the first).
 */
export function swingSummary(frames, handedness, fps, options = {}) {
  if (!frames.some((f) => f.worldLandmarks)) return null

  const swings = findSwings(frames, handedness, fps, options.slowMotion).map((sw) => ({
    ...sw,
    peakTime: frames[sw.peakIndex].time,
  }))
  let swingIndex = Math.min(options.swingIndex ?? 0, Math.max(0, swings.length - 1))
  if (options.nearTime !== undefined && swings.length > 0) {
    const gap = (sw) => Math.abs(sw.peakTime - options.nearTime)
    swingIndex = swings.indexOf(swings.reduce((best, sw) => (gap(sw) < gap(best) ? sw : best)))
  }
  const swing = swings[swingIndex] ?? null
  // Measure only the chosen swing's frames.
  const inSwing = swing ? frames.slice(swing.startIndex, swing.endIndex + 1) : frames
  const withPlayer = inSwing.filter((f) => f.worldLandmarks)
  if (withPlayer.length === 0) return null

  const metrics = withPlayer.map((f) => frameMetrics(f, handedness))
  const values = (key) => metrics.map((m) => m[key]).filter(Number.isFinite)
  const motion = swingMotion(frames, handedness, fps, { ...options, swing })
  const finishFrames = motion
    ? inSwing.filter((frame) => frame.time > motion.contactTime)
    : []
  const finishHeights = finishFrames
    .filter((frame) => frame.worldLandmarks)
    .map((frame) => frameMetrics(frame, handedness).wristAboveShoulder)
    .filter(Number.isFinite)
  const hasFinish = finishFrames.length > 0 &&
    finishFrames[finishFrames.length - 1].time - motion.contactTime >=
      0.15 * (options.slowMotion ?? 1)

  const j = sideJoints(handedness)
  const armFrames = withPlayer.filter((f) =>
    [j.shoulder, j.elbow, j.wrist].every((p) => isReliable(f, p)),
  ).length

  return {
    swings,
    swingIndex,
    swing,
    motion,
    framesWithPlayer: frames.filter((f) => f.worldLandmarks).length,
    totalFrames: frames.length,
    // Share of frames (with a player) where the hitting arm could be trusted.
    armCoverage: armFrames / withPlayer.length,
    armCoverageLow: armFrames / withPlayer.length < MIN_ARM_COVERAGE,
    playerCoverage: withPlayer.length / inSwing.length,
    metricCoverage: {
      knee: values('kneeAngle').length / inSwing.length,
      rotation: values('shoulderHipSeparation').length / inSwing.length,
      finish: hasFinish ? finishHeights.length / finishFrames.length : 0,
    },
    finishHeight: maxOf(finishHeights),
    lowestKneeAngle: minOf(values('kneeAngle')),
    highestWrist: maxOf(values('wristAboveShoulder')),
    maxSeparation: maxOf(values('shoulderHipSeparation').map(Math.abs)),
  }
}

/**
 * Transparent, experimental groundstroke game rules, not calibrated coaching
 * or a skill rating. Missing measurements never become zero-point penalties
 * or a rescaled score: the total is withheld until every part is available.
 */
export function styleScore(summary) {
  if (!summary) return null
  const enough = (key) => summary.metricCoverage?.[key] >= MIN_ARM_COVERAGE
  const points = (value, start, end, max) =>
    Math.round(Math.min(1, Math.max(0, (value - start) / (end - start))) * max)
  const part = (id, label, value, max, start, end, observed, feedback) => {
    const earned = Number.isFinite(value) && enough(id) ? points(value, start, end, max) : null
    return {
      id, label, max, points: earned, observed,
      feedback: earned === null
        ? 'Keep these body points visible throughout the swing to get feedback.'
        : feedback[earned / max >= 0.7 ? 'high' : 'low'],
    }
  }
  const parts = [
    part('knee', 'Knee bend', Number.isFinite(summary.lowestKneeAngle) ? 180 - summary.lowestKneeAngle : null, 35, 10, 55,
      Number.isFinite(summary.lowestKneeAngle) ? `${Math.round(summary.lowestKneeAngle)}° at deepest bend` : null,
      {
        high: 'A clear knee bend was tracked. Replay your preparation to see when you load into it.',
        low: 'Less knee bend was tracked. Review your preparation with your legs fully visible before comparing another swing.',
      }),
    part('rotation', 'Body rotation', summary.maxSeparation, 35, 5, 45,
      Number.isFinite(summary.maxSeparation) ? `${Math.round(summary.maxSeparation)}° shoulder–hip separation` : null,
      {
        high: 'A clear shoulder–hip turn was tracked. Replay the lead-up to contact to review the sequence.',
        low: 'Less shoulder–hip separation was tracked. Review your turn before contact; the camera angle can hide it.',
      }),
    part('finish', 'High finish', summary.finishHeight, 30, -0.25, 0.75,
      Number.isFinite(summary.finishHeight) ? `${summary.finishHeight.toFixed(2)} torso lengths above the shoulder` : null,
      {
        high: 'Your tracked wrist finished above the shoulder after contact, earning strong high-finish points.',
        low: 'Your tracked finish stayed lower. Check the contact frame and full follow-through; a slice may naturally finish lower.',
      }),
  ]
  const trackingReliable = summary.playerCoverage >= MIN_ARM_COVERAGE &&
    summary.armCoverage >= MIN_ARM_COVERAGE
  const complete = parts.every((item) => item.points !== null)
  const ready = trackingReliable && complete && Boolean(summary.swing) && Boolean(summary.motion)
  const focus = ready
    ? parts.reduce((lowest, item) => item.points / item.max < lowest.points / lowest.max ? item : lowest)
    : null
  return {
    total: ready ? parts.reduce((sum, item) => sum + item.points, 0) : null,
    parts,
    focus: focus ? { label: focus.label, feedback: focus.feedback } : null,
    reason: ready ? null : !trackingReliable
      ? 'Keep your whole body and hitting arm visible, then analyze again. Tracking is too patchy for a score.'
      : !summary.swing || !summary.motion
        ? 'A clear swing is needed for a score. Try a clip with the full preparation and finish.'
        : 'Not enough reliable knee, rotation or post-contact frames. Include your legs and the full finish, and check the contact frame.',
  }
}
