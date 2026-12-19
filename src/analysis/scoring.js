import { frameMetrics } from './angles'
import { swingMotion } from './motion'

/**
 * Summary numbers for a whole swing, built from every frame's metrics.
 * This is the raw material for the style score.
 */
export function swingSummary(frames, handedness, fps) {
  const metrics = frames
    .map((f) => frameMetrics(f.worldLandmarks, handedness))
    .filter(Boolean)
  if (metrics.length === 0) return null

  const values = (key) => metrics.map((m) => m[key])
  return {
    motion: swingMotion(frames, handedness, fps),
    framesWithPlayer: metrics.length,
    totalFrames: frames.length,
    lowestKneeAngle: Math.min(...values('kneeAngle')),
    highestWrist: Math.max(...values('wristAboveShoulder')),
    maxSeparation: Math.max(...values('shoulderHipSeparation').map(Math.abs)),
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
