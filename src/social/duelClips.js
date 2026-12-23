// Fingerprints of clips already entered in duels, to refuse a reused clip.
// On this device only until accounts exist; then they belong on the server,
// so a clip can't be reused from another phone either.
const PRINTS_KEY = 'hot-swing:duel-prints'
const MAX_SAVED_CLIPS = 40

export function savedDuelClips() {
  try {
    return JSON.parse(localStorage.getItem(PRINTS_KEY) ?? '[]').map((clip) => clip.prints)
  } catch {
    return []
  }
}

export function saveDuelClip(duelId, prints) {
  try {
    const saved = JSON.parse(localStorage.getItem(PRINTS_KEY) ?? '[]')
    // Two decimals is plenty for matching and keeps storage small.
    const compact = prints.map(({ time, print }) => ({
      time: Math.round(time * 1000) / 1000,
      print: print.map((channel) => channel.map((v) => (v === null ? null : Math.round(v * 100) / 100))),
    }))
    localStorage.setItem(PRINTS_KEY, JSON.stringify([...saved, { duelId, at: Date.now(), prints: compact }].slice(-MAX_SAVED_CLIPS)))
  } catch {
    // Storage full or blocked: the duel still counts.
  }
}
