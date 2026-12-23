import { createContext, useContext, useMemo, useReducer } from 'react'
import { DEMO_TEAM, DUELS, HOT_SWING, ME, PLAYERS, POSTS } from './demoData'
import { saveDuelClip } from './duelClips'
import { duelRecap, randomTask, settleDuel } from './duels'

// The social state for the app. For now it starts from demo data and lives
// in memory. Each action here becomes a database call once accounts exist,
// so pages only talk to this store, never to the data directly.

const SocialContext = createContext(null)

// Checking in lasts this long unless you check out first.
export const ON_COURT_LIMIT_MS = 2 * 60 * 60 * 1000
// Your own check-in survives a page refresh. Saved on this device only.
const ON_COURT_KEY = 'hot-swing:on-court'

function savedCheckIn(now) {
  try {
    const started = Number(localStorage.getItem(ON_COURT_KEY))
    return started && now - started < ON_COURT_LIMIT_MS ? started : null
  } catch {
    return null
  }
}

function saveCheckIn(started) {
  try {
    if (started) localStorage.setItem(ON_COURT_KEY, String(started))
    else localStorage.removeItem(ON_COURT_KEY)
  } catch {
    // Private browsing can block storage; the check-in still works until refresh.
  }
}

// onCourt in the demo data is minutes on court so far; in the store it is
// when the player checked in (a timestamp), so the timers count up live.
function initialState() {
  const now = Date.now()
  const players = PLAYERS.map((p) => ({
    ...p,
    onCourt: p.id === ME ? savedCheckIn(now) : p.onCourt === null ? null : now - p.onCourt * 60000,
  }))
  return { ...baseState, players }
}

const baseState = {
  players: PLAYERS,
  posts: POSTS,
  duels: DUELS,
  team: DEMO_TEAM,
  hotSwing: HOT_SWING,
  kudosGiven: {},
  nudged: {},
  toast: null,
}

function reducer(state, action) {
  switch (action.type) {
    case 'kudos': {
      const given = Boolean(state.kudosGiven[action.postId])
      return {
        ...state,
        kudosGiven: { ...state.kudosGiven, [action.postId]: !given },
        posts: state.posts.map((post) =>
          post.id === action.postId ? { ...post, kudos: post.kudos + (given ? -1 : 1) } : post,
        ),
      }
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
      const post = { ...action.post, id: `p${Date.now()}`, type: 'swing', playerId: ME, ago: 'just now', kudos: 0, comments: 0 }
      return { ...state, posts: [post, ...state.posts], toast: 'Posted to your team feed' }
    }
    case 'answerDuel': {
      // You answered a duel the rival already entered; settle it.
      const duel = state.duels.find((d) => d.id === action.duelId)
      if (!duel || duel.status !== 'yours') return state
      saveDuelClip(duel.id, action.entry.prints)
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
        commentaryLabel: 'Recap',
      }
      const won = settled.result === 0
      return {
        ...state,
        duels: [done, ...state.duels.filter((d) => d.id !== duel.id)],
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
      saveCheckIn(started)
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
      if (stale(state.players.find((p) => p.id === ME) ?? { onCourt: null })) saveCheckIn(null)
      return { ...state, players: state.players.map((p) => (stale(p) ? { ...p, onCourt: null } : p)) }
    }
    case 'clearToast':
      return { ...state, toast: null }
    default:
      return state
  }
}

export function SocialProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState)
  const value = useMemo(() => {
    const player = (id) => state.players.find((p) => p.id === id) ?? null
    return {
      ...state,
      me: player(ME),
      player,
      // Players sorted by a stat, best first.
      ranked: (key = 'elo') => [...state.players].sort((a, b) => b[key] - a[key]),
      giveKudos: (postId) => dispatch({ type: 'kudos', postId }),
      nudge: (playerId) => dispatch({ type: 'nudge', playerId }),
      challenge: (opponent, mode, task = randomTask()) => dispatch({ type: 'challenge', opponent, mode, task }),
      answerDuel: (duelId, entry) => dispatch({ type: 'answerDuel', duelId, entry }),
      share: (post) => dispatch({ type: 'share', post }),
      checkIn: () => dispatch({ type: 'checkIn', at: Date.now() }),
      checkOut: () => dispatch({ type: 'checkIn', at: null }),
      expireCheckIns: (now) => dispatch({ type: 'expireCheckIns', now }),
      clearToast: () => dispatch({ type: 'clearToast' }),
    }
  }, [state])
  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSocial() {
  const value = useContext(SocialContext)
  if (!value) throw new Error('useSocial must be used inside SocialProvider')
  return value
}
