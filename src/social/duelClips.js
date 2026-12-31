// Fingerprints of clips already entered in duels, to refuse a reused clip.
// On this device only until accounts exist; then they belong on the server,
// so a clip can't be reused from another phone either.
const PRINTS_KEY = 'hot-swing:duel-prints'
const MAX_SAVED_CLIPS = 40

export function legacyDuelClips() {
  try {
    const saved = JSON.parse(localStorage.getItem(PRINTS_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((clip) => Array.isArray(clip?.prints)).slice(-MAX_SAVED_CLIPS) : []
  } catch {
    return []
  }
}

export function compactDuelClip(duelId, prints, at) {
  // Two decimals is plenty for matching and keeps storage small.
  const compact = prints.map(({ time, print }) => ({
    time: Math.round(time * 1000) / 1000,
    print: print.map((channel) => channel.map((v) => (v === null ? null : Math.round(v * 100) / 100))),
  }))
  return { duelId, at, prints: compact }
}
