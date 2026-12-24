import { frameMetrics, isReliable, sideJoints } from './angles'
import { findSwings, swingMotion } from './motion'
import { racketSpeed } from './racket'
import { swingTechnique } from './technique'

// Below this share of frames with a trusted hitting arm, warn that numbers may be off.
const MIN_ARM_COVERAGE = 0.7
// Below this share, tracking is too patchy to score at all. Between this and
// MIN_ARM_COVERAGE the swing is still scored, marked as a rough score.
const MIN_SCORE_COVERAGE = 0.5
// A swing is scored only if parts worth at least this many of the 100
// points could be measured.
const MIN_MEASURED_POINTS = 50
// Consistency needs at least this many scored swings to compare.
const CONSISTENCY_MIN_SWINGS = 3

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
  const technique = swingTechnique(frames, handedness, fps, { swing, motion, slowMotion: options.slowMotion ?? 1 })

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
    technique,
    stroke: strokeType(technique, motion, handedness),
    // Racket speed, when the racket was found through the hitting zone.
    racket: racketSpeed(frames, handedness, fps, { motion, slowMotion: options.slowMotion ?? 1 }),
    metricCoverage: {
      turn: technique?.coverage.turn ?? 0,
      legs: technique?.coverage.legs ?? 0,
      path: Number.isFinite(motion?.pathAngle) ? 1 : 0,
      contact: technique?.coverage.contact ?? 0,
    },
    lowestKneeAngle: minOf(values('kneeAngle')),
    highestWrist: maxOf(values('wristAboveShoulder')),
    maxSeparation: maxOf(values('shoulderHipSeparation').map(Math.abs)),
  }
}

// Hand path angles (degrees upward at contact) that earn full path points.
// Measured racket paths rise about 20° for a flat drive and 28–40° for
// topspin; the hand rises less steeply than the racket head, so the hand's
// target starts lower.
export const PATH_TARGET = { min: 15, max: 40, zeroBelow: -5, zeroAbove: 65 }
// A slice is hit high to low: an approach-shot slice drops about 20°. Full
// points for a hand dropping 10–35° through contact, nothing for a swing that
// is neither a clear drive nor a clear slice (around -5°), or that chops
// straight down.
export const SLICE_TARGET = { min: -35, max: -10, zeroBelow: -60, zeroAbove: -5 }

/**
 * Which stroke a swing was, from the measurements: side is 'forehand' or
 * 'backhand' (from which way the shoulders turned into the shot; a
 * right-hander turns counterclockwise, seen from above, on a forehand and
 * clockwise on a backhand), or null if unknown. slice is true when the hand
 * moved downward through contact. Assumes an unmirrored video.
 */
export function strokeType(technique, motion, handedness) {
  const direction = technique?.turnDirection
  const forehandTurn = handedness === 'left' ? -1 : 1
  return {
    side: Number.isFinite(technique?.turnSpeed) && direction ? (direction === forehandTurn ? 'forehand' : 'backhand') : null,
    slice: motion?.pathType === 'slice',
  }
}

/**
 * Experimental game rules for a groundstroke, built on measurements that
 * research ties to better strokes (see technique.js). Not a validated skill
 * rating. Missing measurements never become zero-point penalties: the parts
 * that were measured are scaled up to 100 and the score is marked rough, as
 * long as at least MIN_MEASURED_POINTS worth of parts were measured.
 *
 * Parts: body turn 30, leg drive 25, swing path 25, contact in front 20.
 */
export function styleScore(summary) {
  if (!summary) return null
  const t = summary.technique
  const enough = (key) => summary.metricCoverage?.[key] >= MIN_SCORE_COVERAGE
  const ramp = (value, start, end) => Math.min(1, Math.max(0, (value - start) / (end - start)))
  const part = (id, label, max, share, observed, feedback) => {
    const earned = Number.isFinite(share) && enough(id) ? Math.round(share * max) : null
    return {
      id, label, max, points: earned, observed,
      feedback: earned === null
        ? 'Keep your whole body visible throughout the swing to get this part.'
        : feedback[earned / max >= 0.7 ? 'high' : 'low'],
    }
  }

  const path = summary.motion?.pathAngle
  const slice = summary.stroke?.slice ?? false
  const target = slice ? SLICE_TARGET : PATH_TARGET
  const pathShare = Number.isFinite(path)
    ? path < target.min
      ? ramp(path, target.zeroBelow, target.min)
      : 1 - ramp(path, target.max, target.zeroAbove)
    : null

  const parts = [
    part('turn', 'Body turn', 30, Number.isFinite(t?.turnSpeed) ? ramp(t.turnSpeed, 200, 750) : null,
      Number.isFinite(t?.turnSpeed) ? `shoulders turned at ${Math.round(t.turnSpeed)}°/s` : null,
      {
        high: 'Your upper body whipped around fast. Faster trunk rotation goes with faster racket speed.',
        low: 'Your upper body turned slowly, so the arm did most of the work. Turn your shoulders away on the take-back, then rotate hard toward the net, hips first.',
      }),
    part('legs', 'Leg drive', 25, Number.isFinite(t?.legDrive) ? ramp(t.legDrive, 100, 400) : null,
      Number.isFinite(t?.legDrive) ? `knees straightened at ${Math.round(t.legDrive)}°/s` : null,
      {
        high: 'Your legs pushed up into the shot. Skilled players straighten their knees quickly as they swing forward.',
        low: 'Your legs stayed quiet. Load your knees during the take-back, then push up and through as you swing forward.',
      }),
    part('path', 'Swing path', 25, pathShare,
      Number.isFinite(path) ? `${path > 0 ? '+' : ''}${Math.round(path)}° at contact` : null,
      slice
        ? {
          high: 'A clean slice: your hand moved high to low through contact.',
          low: Number.isFinite(path) && path < SLICE_TARGET.min
            ? 'Your slice chopped down steeply. Swing more forward through the ball, high to low but out toward the target.'
            : 'Your swing was between a slice and a drive. For a slice, start higher and cut down through the ball; for topspin, swing low to high.',
        }
        : {
          high: 'Your hand traveled low to high through contact, the shape of a topspin drive.',
          low: Number.isFinite(path) && path > PATH_TARGET.max
            ? 'Your swing went up steeply, more brush than drive. Swing a bit more forward through the ball.'
            : 'Your swing was fairly flat at contact. Start the forward swing lower and finish higher for topspin.',
        }),
    part('contact', 'Contact in front', 20, Number.isFinite(t?.contactFront) ? ramp(t.contactFront, 0.3, 1) : null,
      Number.isFinite(t?.contactFront) ? `hand ${t.contactFront.toFixed(2)} torso lengths ahead of the hips` : null,
      {
        high: 'You met the ball well out in front of your body.',
        low: Number.isFinite(t?.contactFront) && t.contactFront < 0
          ? 'You met the ball behind your hips, which makes you late. Aim to make contact further in front, with the ball ahead of your front hip.'
          : 'You met the ball only a little in front of your body. Reach contact earlier, further out ahead of your front hip.',
      }),
  ]
  const trackingReliable = summary.playerCoverage >= MIN_SCORE_COVERAGE &&
    summary.armCoverage >= MIN_SCORE_COVERAGE
  // 'high' when every input was tracked well, 'low' when the score is rough.
  const coverages = [summary.playerCoverage, summary.armCoverage, ...Object.values(summary.metricCoverage ?? {})]
  const confidence = coverages.every((c) => c >= MIN_ARM_COVERAGE) ? 'high' : 'low'
  // A part the camera could not see (legs behind a net, say) does not sink
  // the score: the parts that were measured are scaled up to 100, and the
  // score is marked rough. Too little measured, and there is no score.
  const measured = parts.filter((item) => item.points !== null)
  const measuredMax = measured.reduce((sum, item) => sum + item.max, 0)
  const complete = measured.length === parts.length
  const ready = trackingReliable && measuredMax >= MIN_MEASURED_POINTS &&
    Boolean(summary.swing) && Boolean(summary.motion)
  const focus = ready
    ? measured.reduce((lowest, item) => item.points / item.max < lowest.points / lowest.max ? item : lowest)
    : null
  const missing = parts.filter((item) => item.points === null).map((item) => item.label)
  return {
    total: ready ? Math.round((measured.reduce((sum, item) => sum + item.points, 0) / measuredMax) * 100) : null,
    confidence: ready ? (complete ? confidence : 'low') : null,
    parts,
    missing,
    focus: focus ? { label: focus.label, feedback: focus.feedback } : null,
    note: ready && !complete
      ? `${missing.join(' and ')} could not be measured (out of view), so this score comes from the other parts.`
      : null,
    reason: ready ? null : !trackingReliable
      ? 'Keep your whole body and hitting arm visible, then analyze again. Tracking is too patchy for a score.'
      : !summary.swing || !summary.motion
        ? 'A clear swing is needed for a score. Try a clip with the full preparation and finish.'
        : 'Too much of the swing was out of view to score it. Keep your hips, legs and hitting arm in view through the whole swing.',
  }
}

// A moment counts as a full stroke when both its hand speed and its body
// turn reach this share of the clip's typical (median) swing. The swing
// finder also catches running, split steps and the recovery after a stroke;
// those are slow in one or both.
const STROKE_MIN_SHARE = 0.5
// With fewer swings than this there is no "typical swing" to compare to.
const STROKE_FILTER_MIN_SWINGS = 3

// Indexes of swings that look like something other than a full stroke.
function notStrokes(summaries, median) {
  const hand = summaries.map((s) => s?.motion?.wristSpeedMph)
  const turn = summaries.map((s) => s?.technique?.turnSpeed)
  const known = hand.filter(Number.isFinite)
  if (known.length < STROKE_FILTER_MIN_SWINGS) return []
  const handTypical = median(known)
  const turnKnown = turn.filter(Number.isFinite)
  const turnTypical = turnKnown.length ? median(turnKnown) : null
  return summaries.flatMap((_, i) => {
    const slowHand = Number.isFinite(hand[i]) && hand[i] < handTypical * STROKE_MIN_SHARE
    const slowTurn = turnTypical !== null && Number.isFinite(turn[i]) && turn[i] < turnTypical * STROKE_MIN_SHARE
    return slowHand || slowTurn ? [i] : []
  })
}

/**
 * The overall score for a whole clip, from each swing's styleScore and
 * swingSummary (same order). Only swings with a total count toward it; a
 * swing whose tracking was too patchy is left out rather than counted as 0.
 *
 * Returns:
 * - total: the average of the scored swings' totals, or null if none scored
 * - scored / swings: how many swings had a total and counted, out of how many
 * - skipped: indexes of moments that were not full strokes (left out)
 * - best: { index, total } for the highest-scoring swing, or null
 * - perSwing: each swing's total (null where it had none), for a chart
 * - parts: each scoring part's average points over the scored swings
 * - focus: the part with the lowest average share of its points
 * - wristSpeed: { average, top } hand speed in mph over swings that had one
 * - racketSpeed: { average, top, swings } racket speed in mph over swings
 *   where the racket was followed through contact
 * - consistency: 0–100, how alike the scored swings are (swing path,
 *   and body turn speed), or null with fewer than 3 scored swings
 */
export function sessionScore(scores, summaries = []) {
  const average = (values) =>
    values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null
  const median = (values) => {
    const sorted = [...values].sort((x, y) => x - y)
    const m = Math.floor(sorted.length / 2)
    return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2
  }
  const skipped = notStrokes(summaries, median)
  const perSwing = scores.map((score) => (Number.isFinite(score?.total) ? score.total : null))
  const scored = perSwing
    .map((total, index) => ({ total, index }))
    .filter((s) => s.total !== null && !skipped.includes(s.index))

  const total = scored.length ? Math.round(average(scored.map((s) => s.total))) : null
  const best = scored.reduce((top, s) => (!top || s.total > top.total ? s : top), null)

  const partIds = scores.find((score) => score?.parts)?.parts ?? []
  const parts = partIds.map(({ id, label, max }) => {
    const points = scored
      .map((s) => scores[s.index].parts.find((part) => part.id === id)?.points)
      .filter(Number.isFinite)
    return { id, label, max, points: points.length ? Math.round(average(points)) : null }
  })
  const rated = parts.filter((part) => part.points !== null)
  const focus = rated.length
    ? rated.reduce((low, part) => (part.points / part.max < low.points / low.max ? part : low))
    : null

  const speeds = summaries
    .filter((_, index) => !skipped.includes(index))
    .map((s) => s?.motion?.wristSpeedMph)
    .filter(Number.isFinite)
  const rackets = summaries
    .filter((_, index) => !skipped.includes(index))
    .map((s) => s?.racket?.speedMph)
    .filter(Number.isFinite)

  // Repeatability is a sign of skill: compare the scored swings to each other.
  const scoredSummaries = scored.map((s) => summaries[s.index]).filter(Boolean)
  let consistency = null
  if (scoredSummaries.length >= CONSISTENCY_MIN_SWINGS) {
    // A robust spread (median distance from the median, scaled to match a
    // standard deviation), so one stray swing doesn't sink the whole session.
    const spread = (values) => {
      if (values.length < 2) return null
      const center = median(values)
      return 1.4826 * median(values.map((v) => Math.abs(v - center)))
    }
    const steady = (sd, scale) => (sd === null ? null : Math.max(0, 1 - sd / scale))
    // Turn speed varies in proportion to its size, so compare it relative to the average.
    const turnSpeeds = scoredSummaries.map((s) => s.technique?.turnSpeed).filter(Number.isFinite)
    const turnMean = turnSpeeds.length ? median(turnSpeeds) : 0
    const turnSteady = turnMean > 0 ? steady(spread(turnSpeeds), turnMean * 0.5) : null
    const shares = [
      steady(spread(scoredSummaries.map((s) => s.motion?.pathAngle).filter(Number.isFinite)), 20),
      // Contact point is left out: from one camera it is too noisy to tell
      // a player's variation from the measurement's.
      turnSteady,
    ].filter((v) => v !== null)
    consistency = shares.length ? Math.round(average(shares) * 100) : null
  }

  return {
    total,
    scored: scored.length,
    skipped,
    rough: scores.filter((score) => Number.isFinite(score?.total) && score.confidence === 'low').length,
    swings: scores.length,
    best: best ? { index: best.index, total: best.total } : null,
    perSwing,
    parts,
    focus: focus ? { id: focus.id, label: focus.label } : null,
    wristSpeed: { average: average(speeds), top: speeds.length ? Math.max(...speeds) : null },
    racketSpeed: { average: average(rackets), top: rackets.length ? Math.max(...rackets) : null, swings: rackets.length },
    consistency,
  }
}
