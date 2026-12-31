// Versioned, device-only summaries. Source videos and full pose frames are
// deliberately excluded; a reload restores history, not the source replay.
export const SNAPSHOT_KEY = 'hot-swing:activity:v1'
const object = (value) => value && typeof value === 'object' && !Array.isArray(value)
const number = (value) => Number.isFinite(value) ? value : null

export function compactSession(value) {
  if (!object(value) || typeof value.id !== 'string' || !Number.isFinite(value.at) || !(value.swings > 0)) return null
  return {
    id: value.id, at: value.at, fileName: String(value.fileName ?? 'Swing session').slice(0, 200),
    swings: value.swings, scored: number(value.scored), score: number(value.score),
    racketSpeed: number(value.racketSpeed), handSpeed: number(value.handSpeed),
    consistency: number(value.consistency),
    focus: typeof value.focus === 'string' ? value.focus.slice(0, 100) : null,
    feedback: typeof value.feedback === 'string' ? value.feedback.slice(0, 600) : null,
  }
}

export function readSnapshot(storage) {
  try {
    const saved = JSON.parse((storage ?? globalThis.localStorage).getItem(SNAPSHOT_KEY))
    if (!object(saved) || saved.version !== 1) return null
    if (!Array.isArray(saved.players) || !saved.players.every((p) => object(p) && typeof p.id === 'string' && ['elo', 'wins', 'losses', 'bestScore', 'topSpeed'].every((key) => Number.isFinite(p[key])))) return null
    if (!Array.isArray(saved.posts) || !saved.posts.every((p) => object(p) && typeof p.id === 'string' && ['swing', 'duel', 'recap', 'nudge'].includes(p.type) && (p.type !== 'swing' || object(p.stats)))) return null
    const ids = new Set(saved.players.map((p) => p.id))
    if (!saved.players.some((p) => p.id === 'you')) return null
    if (!Array.isArray(saved.duels) || !saved.duels.every((d) => object(d) && typeof d.id === 'string' && ids.has(d.challenger) && ids.has(d.opponent) && ['yours', 'theirs', 'done'].includes(d.status) && (d.status === 'done' ? (object(d.a) && object(d.b) && object(d.elo)) : Array.isArray(d.task)))) return null
    if (![saved.kudosGiven, saved.myComments].every(object)) return null
    if (!Object.values(saved.myComments).every((comments) => Array.isArray(comments) && comments.every((c) => object(c) && typeof c.text === 'string'))) return null
    if (!Array.isArray(saved.enteredClips) || !saved.enteredClips.every((clip) => object(clip) && Array.isArray(clip.prints))) return null
    if (!Array.isArray(saved.sessions)) return null
    return {
      players: saved.players, posts: saved.posts, duels: saved.duels,
      kudosGiven: saved.kudosGiven, myComments: saved.myComments,
      enteredClips: saved.enteredClips.slice(-40),
      sessions: saved.sessions.map(compactSession).filter(Boolean).slice(0, 50),
    }
  } catch {
    return null
  }
}

export function writeSnapshot(state, storage) {
  try {
    const { players, posts, duels, kudosGiven, myComments, enteredClips, sessions } = state
    ;(storage ?? globalThis.localStorage).setItem(SNAPSHOT_KEY, JSON.stringify({
      version: 1,
      players: players.map(({ id, elo, wins, losses, bestScore, topSpeed, onCourt }) => ({ id, elo, wins, losses, bestScore, topSpeed, onCourt })),
      posts: posts.slice(0, 200), duels: duels.slice(0, 200), kudosGiven, myComments,
      enteredClips: enteredClips.slice(-40), sessions: sessions.map(compactSession).filter(Boolean).slice(0, 50),
    }))
    return true
  } catch {
    return false
  }
}
