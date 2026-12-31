import { DEMO_TEAM, DUELS, HOT_SWING, ME, PLAYERS, POSTS } from './demoData'
import { compactDuelClip, legacyDuelClips } from './duelClips'
import { duelRecap, entryProblem, settleDuel } from './duels'
import { compactSession, readSnapshot } from './persistence'

// Checking in lasts this long unless you check out first.
export const ON_COURT_LIMIT_MS = 2 * 60 * 60 * 1000
// Your own check-in survives a page refresh. Saved on this device only.
const ON_COURT_KEY = 'hot-swing:on-court'

function savedCheckIn(now) {
  try {
    const started = Number(localStorage.getItem(ON_COURT_KEY))
    return started && started <= now && now - started < ON_COURT_LIMIT_MS ? started : null
  } catch {
    return null
  }
}

// Kudos you gave and comments you wrote, kept on this device until accounts
// exist. kudos: { postId: true }; comments: { postId: [{ id, text, at, replyTo? }] }.
const KUDOS_KEY = 'hot-swing:kudos'
const COMMENTS_KEY = 'hot-swing:comments'
const MAX_COMMENT = 200

function loadSaved(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

// onCourt in the demo data is minutes on court so far; in the store it is
// when the player checked in (a timestamp), so the timers count up live.
export function initialState(now = Date.now()) {
  const players = PLAYERS.map((p) => ({
    ...p,
    onCourt: p.id === ME ? savedCheckIn(now) : p.onCourt === null ? null : now - p.onCourt * 60000,
  }))
  const kudosGiven = loadSaved(KUDOS_KEY)
  const myComments = loadSaved(COMMENTS_KEY)
  const posts = POSTS.map((post) => (kudosGiven[post.id] ? { ...post, kudos: post.kudos + 1 } : post))
  const fallback = { ...baseState, players, posts, kudosGiven, myComments, enteredClips: legacyDuelClips() }
  const saved = readSnapshot()
  if (!saved) return fallback
  return {
    ...fallback, ...saved,
    // Leave fictional teammates' check-ins fresh; restore only your own.
    players: players.map((p) => {
      const stored = saved.players.find((item) => item.id === p.id)
      if (!stored) return p
      const onCourt = p.id === ME
        ? (Number.isFinite(stored.onCourt) && stored.onCourt <= now && now - stored.onCourt < ON_COURT_LIMIT_MS ? stored.onCourt : null)
        : p.onCourt
      return { ...p, ...stored, onCourt }
    }),
  }
}

const baseState = {
  players: PLAYERS,
  posts: POSTS,
  duels: DUELS,
  team: DEMO_TEAM,
  hotSwing: HOT_SWING,
  kudosGiven: {},
  myComments: {},
  nudged: {},
  toast: null,
  sessions: [],
  enteredClips: [],
}

export function reducer(state, action) {
  switch (action.type) {
    case 'saveSession': {
      const session = compactSession(action.session)
      if (!session) return state
      const previous = state.sessions.find((item) => item.id === session.id)
      if (JSON.stringify(previous) === JSON.stringify(session)) return state
      return {
        ...state,
        sessions: [session, ...state.sessions.filter((item) => item.id !== session.id)].slice(0, 50),
        players: state.players.map((p) => p.id !== ME ? p : {
          ...p,
          bestScore: Math.max(p.bestScore, session.score ?? 0),
          // Hand speed and racket speed must never be mixed on the ladder.
          topSpeed: Math.max(p.topSpeed, session.racketSpeed ?? 0),
        }),
      }
    }
    case 'kudos': {
      const given = Boolean(state.kudosGiven[action.postId])
      const kudosGiven = { ...state.kudosGiven }
      if (given) delete kudosGiven[action.postId]
      else kudosGiven[action.postId] = true
      return {
        ...state,
        kudosGiven,
        posts: state.posts.map((post) =>
          post.id === action.postId ? { ...post, kudos: post.kudos + (given ? -1 : 1) } : post,
        ),
      }
    }
    case 'comment': {
      const text = action.text.trim().slice(0, MAX_COMMENT)
      if (!text) return state
      const comment = { id: `m${action.at}`, text, at: action.at }
      if (typeof action.replyTo === 'string') comment.replyTo = action.replyTo
      const mine = [...(state.myComments[action.postId] ?? []), comment]
      const myComments = { ...state.myComments, [action.postId]: mine }
      return { ...state, myComments }
    }
    case 'nudge': {
      const player = state.players.find((p) => p.id === action.playerId)
      return {
        ...state,
        nudged: { ...state.nudged, [action.playerId]: true },
        toast: `Nudge sent to ${player?.name.split(' ')[0] ?? 'them'}`,
      }
    }
    case 'challenge': {
      const duel = {
        id: `d${Date.now()}`,
        challenger: ME,
        opponent: action.opponent,
        mode: action.mode,
        status: 'theirs',
        ago: 'just now',
        task: action.task,
      }
      const player = state.players.find((p) => p.id === action.opponent)
      return { ...state, duels: [duel, ...state.duels], toast: `Challenge sent to ${player?.name.split(' ')[0]}` }
    }
    case 'share': {
      const post = { ...action.post, id: `p${Date.now()}`, type: 'swing', playerId: ME, ago: 'just now', kudos: 0, comments: [] }
      return { ...state, posts: [post, ...state.posts], toast: 'Posted to your team feed' }
    }
    case 'answerDuel': {
      // You answered a duel the rival already entered; settle it.
      const duel = state.duels.find((d) => d.id === action.duelId)
      if (!duel || duel.status !== 'yours') return state
      if (entryProblem(action.entry, state.enteredClips.map((clip) => clip.prints))) return state
      const rival = state.players.find((p) => p.id === duel.challenger)
      const me = state.players.find((p) => p.id === ME)
      const settled = settleDuel(duel.mode, duel.theirs, action.entry.stats, rival.elo, me.elo)
      const done = {
        ...duel,
        status: 'done',
        ago: 'just now',
        a: duel.theirs,
        b: action.entry.stats,
        elo: settled.elo,
        commentary: duelRecap(duel.mode, duel.theirs, action.entry.stats, 'b', rival.name.split(' ')[0]),
      }
      const won = settled.result === 0
      return {
        ...state,
        duels: [done, ...state.duels.filter((d) => d.id !== duel.id)],
        enteredClips: [...state.enteredClips, compactDuelClip(duel.id, action.entry.prints, action.at)].slice(-40),
        players: state.players.map((p) => {
          if (p.id === ME) return { ...p, elo: settled.ratings.b, wins: p.wins + (won ? 1 : 0), losses: p.losses + (settled.result === 1 ? 1 : 0) }
          if (p.id === rival.id) return { ...p, elo: settled.ratings.a, wins: p.wins + (settled.result === 1 ? 1 : 0), losses: p.losses + (won ? 1 : 0) }
          return p
        }),
        toast: settled.result === 0.5 ? 'A tie!' : won ? `You won! +${settled.elo.b} ELO` : `${rival.name.split(' ')[0]} won this one. ${settled.elo.b} ELO`,
      }
    }
    case 'checkIn': {
      const started = action.at
      return {
        ...state,
        players: state.players.map((p) => (p.id === ME ? { ...p, onCourt: started } : p)),
        toast: started ? 'You’re on court. Your team can see you’re hitting.' : 'Checked out. Nice session.',
      }
    }
    case 'expireCheckIns': {
      // Anyone past the time limit is taken off court.
      const stale = (p) => p.onCourt !== null && action.now - p.onCourt >= ON_COURT_LIMIT_MS
      if (!state.players.some(stale)) return state
      return { ...state, players: state.players.map((p) => (stale(p) ? { ...p, onCourt: null } : p)) }
    }
    case 'clearToast':
      return { ...state, toast: null }
    default:
      return state
  }
}
