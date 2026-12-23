// ELO for swing duels. A duel is won by the higher style score.

export const K_FACTOR = 32
export const STARTING_ELO = 1000

// Rank tiers, lowest first.
export const TIERS = [
  { name: 'Rookie', min: 0 },
  { name: 'Rally', min: 1000 },
  { name: 'Topspin', min: 1200 },
  { name: 'Ace', min: 1400 },
  { name: 'Hot Swing', min: 1600 },
]

// The chance that a player rated `a` beats one rated `b`.
export function expectedScore(a, b) {
  return 1 / (1 + 10 ** ((b - a) / 400))
}

// New ratings after a duel. result is 1 if A won, 0 if B won, 0.5 for a tie.
// Returns { a, b, deltaA, deltaB }; the deltas always add up to zero.
export function rateDuel(a, b, result) {
  const deltaA = Math.round(K_FACTOR * (result - expectedScore(a, b)))
  return { a: a + deltaA, b: b - deltaA, deltaA, deltaB: -deltaA }
}

// The duel result from two style scores: 1, 0 or 0.5.
export function duelResult(scoreA, scoreB) {
  if (scoreA === scoreB) return 0.5
  return scoreA > scoreB ? 1 : 0
}

// The tier for a rating, with progress (0 to 1) toward the next one.
export function tierFor(elo) {
  let index = 0
  for (let i = 0; i < TIERS.length; i++) if (elo >= TIERS[i].min) index = i
  const tier = TIERS[index]
  const next = TIERS[index + 1] ?? null
  const progress = next ? (elo - tier.min) / (next.min - tier.min) : 1
  return { ...tier, index, next, progress: Math.min(1, Math.max(0, progress)) }
}
