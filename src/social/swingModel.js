import { styleScore } from '../analysis/scoring'

// Demo swings for the off-court game: a stick-figure forehand drawn from the
// same four numbers the style score uses (body turn speed, leg drive, swing
// path, contact point), scored by the real styleScore. What you see drives
// the score: a bigger, faster turn on screen is a higher body-turn number.
// Once accounts exist, teammates' real analyzed swings replace these.

/** Small seeded random numbers (mulberry32), so a day's round is the same for everyone. */
export function seeded(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A seed from a string (e.g. a date). */
export function hashString(text) {
  let h = 2166136261
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}

/** The style score for a modeled swing: { total, parts, focus }. */
export function scoreSwing(params) {
  return styleScore({
    swing: { startIndex: 0, endIndex: 1 },
    motion: { pathAngle: params.path, pathType: params.path >= 10 ? 'topspin' : 'flat', wristSpeedMph: null },
    technique: { turnSpeed: params.turn, legDrive: params.legs, contactFront: params.front, turnDirection: 1 },
    stroke: { side: 'forehand', slice: false },
    playerCoverage: 1,
    armCoverage: 1,
    metricCoverage: { turn: 1, legs: 1, path: 1, contact: 1 },
  })
}

const lerp = (a, b, t) => a + (b - a) * t
const clamp01 = (t) => Math.min(1, Math.max(0, t))
const ease = (t) => t * t * (3 - 2 * t)
const rad = (deg) => (deg * Math.PI) / 180

// Where the swing is at time t (0 to 1, one loop): take-back, forward swing
// (contact halfway through it), then the finish.
const TAKEBACK_END = 0.32
const FORWARD_LENGTH = 0.4
export const CONTACT_T = TAKEBACK_END + FORWARD_LENGTH / 2

/**
 * The stick figure at time t for swing params { turn, legs, path, front }.
 * Returns joints in 3D meters (x toward the net, y up, z to the player's
 * right): head, shoulders, elbow, hand, racket tip, hips, knees, ankles.
 */
export function swingPose(params, t) {
  // How far the shoulders coil and uncoil, and the knees bend and drive.
  const coil = lerp(55, 115, clamp01((params.turn - 200) / 600))
  const finishTurn = lerp(-25, -70, clamp01((params.turn - 200) / 600))
  const bend = lerp(28, 48, clamp01((params.legs - 100) / 300))
  const drive = lerp(4, 40, clamp01((params.legs - 100) / 300))
  const reach = lerp(0.42, 0.85, clamp01((params.front + 0.2) / 1.2))

  const back = clamp01(t / TAKEBACK_END)
  const u = clamp01((t - TAKEBACK_END) / FORWARD_LENGTH)
  // Shoulder facing angle (degrees; positive = turned away from the net).
  const shoulders = t < TAKEBACK_END ? lerp(15, coil, ease(back)) : lerp(coil, finishTurn, ease(u))
  // Hips lag the shoulders on the way forward.
  const hips = t < TAKEBACK_END ? shoulders * 0.55 : lerp(coil * 0.55, finishTurn * 0.6, ease(clamp01(u * 1.3)))
  // Knee bend: loads in the take-back, drives up through contact.
  const kneeBend = t < TAKEBACK_END ? lerp(12, bend, ease(back)) : lerp(bend, Math.max(6, bend - drive), ease(clamp01(u * 1.6)))

  // Legs: feet planted, left foot forward. Thigh and shin 0.46 m.
  const leg = 0.46
  const span = 2 * leg * Math.cos(rad(kneeBend / 2))
  const feet = { left: [0.32, 0, -0.18], right: [-0.28, 0, 0.22] }
  const hipY = Math.sqrt(Math.max(0.3, span ** 2 - 0.09))
  const hip = [0, hipY, 0]
  const side = (angle, half) => [-Math.sin(rad(angle)) * half, 0, Math.cos(rad(angle)) * half]
  const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k)
  const hipR = add(hip, side(hips, 0.14))
  const hipL = add(hip, side(hips, -0.14))
  const knee = (h, ankle) => {
    const mid = h.map((v, i) => (v + ankle[i]) / 2)
    const out = Math.sqrt(Math.max(0, leg ** 2 - (span / 2) ** 2))
    return [mid[0] + out, mid[1], mid[2]]
  }
  const chest = [hip[0] + 0.04, hip[1] + 0.5, 0]
  const shR = add(chest, side(shoulders, 0.2))
  const shL = add(chest, side(shoulders, -0.2))
  const head = [chest[0] + 0.03, chest[1] + 0.27, 0]

  // The hitting hand travels around the body: behind on the right side,
  // out in front at contact, across to the left shoulder at the finish.
  const around = t < TAKEBACK_END
    ? lerp(40, 160, ease(back))
    : u < 0.5 ? lerp(160, 15, ease(u * 2)) : lerp(15, -115, ease((u - 0.5) * 2))
  const radius = t < TAKEBACK_END ? 0.55 : u < 0.5 ? lerp(0.55, reach, ease(u * 2)) : lerp(reach, 0.38, ease((u - 0.5) * 2))
  const contactY = hipY + 0.08
  // Height: drops into the slot, then rises at the swing-path angle through
  // contact and on up into the finish.
  const rise = Math.tan(rad(params.path)) * 0.9
  const handY = t < TAKEBACK_END
    ? lerp(chest[1] - 0.05, chest[1] - 0.1, back)
    : u < 0.35 ? lerp(chest[1] - 0.1, contactY - rise * 0.15, ease(u / 0.35))
      : u < 0.65 ? contactY + rise * (u - 0.5)
        : lerp(contactY + rise * 0.15, chest[1] + 0.22, ease((u - 0.65) / 0.35))
  const hand = [hip[0] + Math.cos(rad(around)) * radius, handY, Math.sin(rad(around)) * radius]
  const elbow = [(shR[0] + hand[0]) / 2 - 0.05, (shR[1] + hand[1]) / 2 - 0.12, (shR[2] + hand[2]) / 2 + 0.04]

  // The racket points out from the hand, lagging behind in the forward swing
  // and lining up with the arm at contact.
  const lag = t < TAKEBACK_END ? 60 : u < 0.5 ? lerp(70, 0, ease(u * 2)) : lerp(0, -40, (u - 0.5) * 2)
  const out = Math.atan2(hand[2], hand[0]) + rad(lag)
  const tipUp = t < TAKEBACK_END ? 0.25 : u < 0.5 ? lerp(0.1, 0.05, u * 2) : lerp(0.05, 0.4, (u - 0.5) * 2)
  const tip = [hand[0] + Math.cos(out) * 0.6, hand[1] + tipUp, hand[2] + Math.sin(out) * 0.6]

  return {
    head, shR, shL, elbow, hand, tip, hipR, hipL,
    kneeR: knee(hipR, feet.right), kneeL: knee(hipL, feet.left),
    ankleR: feet.right, ankleL: feet.left,
  }
}

/** Projects a 3D joint to 2D screen units, seen from the side and a little in front. */
export function project([x, y, z], view = 30) {
  const a = rad(view)
  return [x * Math.cos(a) - z * Math.sin(a), y]
}

/**
 * The demo pool: a few swings per teammate, with params around their level.
 * players: [{ id, bestScore }]. Returns [{ id, playerId, params, score }].
 */
export function demoSwings(players, seed = 7) {
  const random = seeded(seed)
  const pick = (lo, hi) => lo + (hi - lo) * random()
  return players.flatMap((p) => {
    const level = clamp01(((p.bestScore ?? 75) - 60) / 30)
    return [0, 1, 2].map((k) => {
      const params = {
        turn: Math.round(pick(340, 560) + level * pick(100, 260)),
        legs: Math.round(pick(140, 300) + level * pick(40, 150)),
        path: Math.round(pick(2, 32) + level * pick(0, 8)),
        front: Math.round((pick(0.35, 0.85) + level * pick(0, 0.3)) * 100) / 100,
      }
      return { id: `${p.id}-${k}`, playerId: p.id, params, score: scoreSwing(params) }
    })
  })
}

// Question kinds in a round.
export const ROUND_LENGTH = 5

/**
 * Today's round from the pool, the same for everyone on that date: three
 * "which scored higher?" pairs (clearly different scores, different players)
 * and two "what held this swing back?" questions (a clear weakest part).
 */
export function dailyRound(pool, dateKey) {
  const random = seeded(hashString(dateKey))
  const shuffled = [...pool].sort(() => random() - 0.5)
  const questions = []
  const used = new Set()
  for (const a of shuffled) {
    if (questions.filter((q) => q.kind === 'higher').length >= 3) break
    if (used.has(a.id)) continue
    const b = shuffled.find((s) => !used.has(s.id) && s.id !== a.id && s.playerId !== a.playerId &&
      Math.abs(s.score.total - a.score.total) >= 6 && Math.abs(s.score.total - a.score.total) <= 30)
    if (!b) continue
    used.add(a.id).add(b.id)
    questions.push({ kind: 'higher', swings: [a, b] })
  }
  for (const s of shuffled) {
    if (questions.filter((q) => q.kind === 'weakest').length >= 2) break
    if (used.has(s.id)) continue
    const shares = s.score.parts.map((p) => ({ id: p.id, share: p.points / p.max })).sort((x, y) => x.share - y.share)
    if (shares[1].share - shares[0].share < 0.15) continue
    used.add(s.id)
    questions.push({ kind: 'weakest', swing: s, answer: shares[0].id })
  }
  // Mix the kinds: higher, weakest, higher, weakest, higher.
  const higher = questions.filter((q) => q.kind === 'higher')
  const weakest = questions.filter((q) => q.kind === 'weakest')
  return [higher[0], weakest[0], higher[1], weakest[1], higher[2]].filter(Boolean)
}

/** Today's date as YYYY-MM-DD in local time. */
export function dateKey(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
