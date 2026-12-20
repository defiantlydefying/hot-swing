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
 * options: slowMotion and contactIndex (see swingMotion), and swingIndex,
 * which of the clip's swings to summarize (default: the first).
 */
export function swingSummary(frames, handedness, fps, options = {}) {
  if (!frames.some((f) => f.worldLandmarks)) return null

  const swings = findSwings(frames, handedness, fps, options.slowMotion).map((sw) => ({
    ...sw,
    peakTime: frames[sw.peakIndex].time,
  }))
  const swingIndex = Math.min(options.swingIndex ?? 0, Math.max(0, swings.length - 1))
  const swing = swings[swingIndex] ?? null
  // Measure only the chosen swing's frames.
  const inSwing = swing ? frames.slice(swing.startIndex, swing.endIndex + 1) : frames
  const withPlayer = inSwing.filter((f) => f.worldLandmarks)
  if (withPlayer.length === 0) return null

  const metrics = withPlayer.map((f) => frameMetrics(f, handedness))
  const values = (key) => metrics.map((m) => m[key]).filter((v) => v !== null)

  const j = sideJoints(handedness)
  const armFrames = withPlayer.filter((f) =>
    [j.shoulder, j.elbow, j.wrist].every((p) => isReliable(f, p)),
  ).length

  return {
    swings,
    swingIndex,
    swing,
    motion: swingMotion(frames, handedness, fps, { ...options, swing }),
    framesWithPlayer: frames.filter((f) => f.worldLandmarks).length,
    totalFrames: frames.length,
    // Share of frames (with a player) where the hitting arm could be trusted.
    armCoverage: armFrames / withPlayer.length,
    armCoverageLow: armFrames / withPlayer.length < MIN_ARM_COVERAGE,
    lowestKneeAngle: minOf(values('kneeAngle')),
    highestWrist: maxOf(values('wristAboveShoulder')),
    maxSeparation: maxOf(values('shoulderHipSeparation').map(Math.abs)),
  }
}

/**
 * The style score. Not written yet.
 *
 * Idea: turn each summary number into points (for example, a deeper knee
 * bend earns more, a follow-through that finishes above the shoulder earns
 * more), add them up to a score out of 100, and return one line of feedback
 * per rule. Return null until it is ready.
 */
export function styleScore(summary) {
  void summary
  return null
}
