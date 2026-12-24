import { isReusedClip, swingPrint } from '../analysis/fingerprint'
import { rateDuel } from './elo'
import { sessionScore, styleScore, swingSummary } from '../analysis/scoring'

// Duel rules: every duel comes with a random task, a short sequence of
// strokes to hit in order. A clip filmed earlier is very unlikely to show the
// strokes the task asks for, so the task is the first guard against an old
// highlight clip. The pose fingerprint (see analysis/fingerprint.js) is the
// second: a clip already entered in a duel is refused.

export const STROKES = {
  forehand: 'Forehand',
  backhand: 'Backhand',
  slice: 'Slice',
}
// How often each stroke comes up in a random task.
const STROKE_WEIGHTS = [['forehand', 0.5], ['backhand', 0.32], ['slice', 0.18]]
export const TASK_LENGTH = 3

/** A random task: TASK_LENGTH stroke keys. random: () => number in [0, 1). */
export function randomTask(random = Math.random) {
  return Array.from({ length: TASK_LENGTH }, () => {
    let r = random()
    for (const [key, weight] of STROKE_WEIGHTS) {
      if (r < weight) return key
      r -= weight
    }
    return 'forehand'
  })
}

/** The task key a detected stroke counts as, or null if unknown. */
export function strokeKey(stroke) {
  if (!stroke?.side) return null
  return stroke.slice ? 'slice' : stroke.side
}

/**
 * Matches a task against a clip's strokes, in order (other strokes in
 * between are fine). strokes: [{ index, key }] in time order.
 * Returns the swing index used for each task step (null where not found yet).
 */
export function matchTask(task, strokes) {
  const used = []
  let from = 0
  for (const key of task) {
    const at = strokes.findIndex((s, i) => i >= from && s.key === key)
    if (at === -1) {
      used.push(null)
      continue
    }
    used.push(strokes[at].index)
    from = at + 1
  }
  return used
}

// The strokes that count for a task: every full stroke with a known side.
function taskStrokes(summaries, skipped) {
  return summaries.flatMap((summary, index) => {
    const key = strokeKey(summary?.stroke)
    return key && !skipped.includes(index) ? [{ index, key }] : []
  })
}

/**
 * The index of the swing that finishes a task, once the swings found so far
 * show every stroke in it, or null while some are still missing.
 * swings: from the analyzer, in time order.
 */
export function lastTaskSwing(task, swings, { handedness, fps, slowMotion = 1 }) {
  const summaries = swings.map((swing) => swingSummary(swing.frames, handedness, fps, { slowMotion, nearTime: swing.peakTime }))
  const { skipped } = sessionScore(summaries.map(styleScore), summaries)
  const steps = matchTask(task, taskStrokes(summaries, skipped))
  return steps.every((step) => step !== null) ? Math.max(...steps) : null
}

const round = (v) => (Number.isFinite(v) ? Math.round(v) : null)

/**
 * A clip's entry for a duel: which swings did the task, the stats from those
 * swings, and the clip's fingerprints.
 *
 * swings, summaries, scores: from the analyzer; skipped: swing indexes that
 * were not full strokes (sessionScore). Returns { steps, complete, stats,
 * prints }: steps is the swing index per task step (or null), stats come
 * only from the swings that did the task.
 */
export function duelEntry(task, { swings, summaries, scores, skipped = [], handedness, fps, slowMotion = 1 }) {
  const steps = matchTask(task, taskStrokes(summaries, skipped))
  const complete = steps.every((step) => step !== null)
  const picked = steps.filter((step) => step !== null)
  const totals = picked.map((i) => scores[i]?.total).filter(Number.isFinite)
  const best = (pick) => {
    const values = picked.map((i) => pick(summaries[i])).filter(Number.isFinite)
    return values.length ? Math.max(...values) : null
  }
  const average = (pick) => {
    const values = picked.map((i) => pick(summaries[i])).filter(Number.isFinite)
    return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null
  }
  const racket = best((s) => s?.racket?.speedMph)
  const stats = {
    score: totals.length === picked.length && totals.length ? round(totals.reduce((s, v) => s + v, 0) / totals.length) : null,
    speed: round(racket ?? best((s) => s?.motion?.wristSpeedMph)),
    speedKind: racket !== null ? 'racket' : 'hand',
    // Kept so two clips can be compared fairly when only one tracked the racket.
    handSpeed: round(best((s) => s?.motion?.wristSpeedMph)),
    turn: round(best((s) => s?.technique?.turnSpeed)),
    legs: round(best((s) => s?.technique?.legDrive)),
    path: round(average((s) => s?.motion?.pathAngle)),
  }
  // Fingerprints of every full stroke, not only the task's, so a clip can't
  // be reused for a different task either.
  const prints = summaries.flatMap((summary, index) => {
    if (skipped.includes(index) || !summary?.motion) return []
    const print = swingPrint(swings[index].frames, handedness, fps, { motion: summary.motion, slowMotion })
    return print ? [{ time: summary.motion.contactTime, print }] : []
  })
  return { steps, complete, stats, prints }
}

/** Why an entry can't be entered yet, or null if it can. */
export function entryProblem(entry, earlierClips = []) {
  if (!entry.complete) return 'This clip doesn’t show every stroke in the task yet.'
  if (entry.stats.score === null) return 'Every stroke in the task needs a score. Try a clip where your whole body stays in view.'
  if (earlierClips.some((clip) => isReusedClip(entry.prints, clip))) {
    return 'This looks like a clip you already entered in a duel. Film a fresh one for this task.'
  }
  return null
}

// The stat each duel mode is decided on.
export const MODE_STAT = { style: 'score', speed: 'speed' }

/**
 * Two entries with speeds that can be compared. Racket speed is faster than
 * hand speed, so when either clip couldn't follow the racket, both sides are
 * compared on hand speed (speedKind 'hand'). An entry with no speedKind is
 * racket speed. Returns { a, b }, unchanged when they already match.
 */
export function fairSpeeds(a, b) {
  const kind = (x) => x.speedKind ?? 'racket'
  if (kind(a) === kind(b)) return { a, b }
  const hand = (x) => (kind(x) === 'hand' ? x.speed : x.handSpeed)
  if (!Number.isFinite(hand(a)) || !Number.isFinite(hand(b))) return { a, b }
  return {
    a: { ...a, speed: hand(a), speedKind: 'hand' },
    b: { ...b, speed: hand(b), speedKind: 'hand' },
  }
}

/**
 * Settles a duel once both sides are in. a: challenger's stats, b: the
 * opponent's. Returns { result (1 = challenger won, 0 = opponent, 0.5 tie),
 * elo: { a, b } rating changes, ratings: { a, b } new ratings }.
 */
export function settleDuel(mode, rawA, rawB, ratingA, ratingB) {
  const { a, b } = fairSpeeds(rawA, rawB)
  const key = MODE_STAT[mode] ?? 'score'
  const result = a[key] === b[key] ? 0.5 : a[key] > b[key] ? 1 : 0
  const rated = rateDuel(ratingA, ratingB, result)
  return { result, elo: { a: rated.deltaA, b: rated.deltaB }, ratings: { a: rated.a, b: rated.b } }
}

/**
 * A short recap of a settled duel from the numbers (written by rules, not
 * AI). you: which side is the player ('a' or 'b').
 */
export function duelRecap(mode, rawA, rawB, you, rivalName) {
  const { a, b } = fairSpeeds(rawA, rawB)
  const mine = you === 'a' ? a : b
  const theirs = you === 'a' ? b : a
  const key = MODE_STAT[mode] ?? 'score'
  const won = mine[key] > theirs[key]
  const tie = mine[key] === theirs[key]
  const edges = [
    ['turned faster', mine.turn - theirs.turn, '°/s'],
    ['drove harder off the legs', mine.legs - theirs.legs, '°/s'],
    [mine.speedKind === 'hand' ? 'moved the hand faster' : 'swung faster', mine.speed - theirs.speed, ' mph'],
  ].filter(([, d]) => Number.isFinite(d))
  const yours = edges.filter(([, d]) => d > 0).sort((x, y) => y[1] - x[1])[0]
  const rivals = edges.filter(([, d]) => d < 0).sort((x, y) => x[1] - y[1])[0]
  const head = tie ? `Dead even with ${rivalName}.` : won ? `You beat ${rivalName}, ${mine[key]} to ${theirs[key]}.` : `${rivalName} took it, ${theirs[key]} to ${mine[key]}.`
  const parts = [head]
  if (yours) parts.push(`You ${yours[0]} by ${Math.abs(Math.round(yours[1]))}${yours[2]}.`)
  if (rivals) parts.push(`${rivalName} ${rivals[0]} by ${Math.abs(Math.round(rivals[1]))}${rivals[2]}.`)
  return parts.join(' ')
}
