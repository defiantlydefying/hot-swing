import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState } from 'react'
import { ME } from './demoData'
import { randomTask } from './duels'
import { initialState, reducer } from './state'
import { writeSnapshot } from './persistence'

export { ON_COURT_LIMIT_MS } from './state'
const SocialContext = createContext(null)

export function SocialProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState)
  const [storageAvailable, setStorageAvailable] = useState(true)
  useEffect(() => {
    // Report the result of synchronizing with external device storage.
    // oxlint-disable-next-line react/set-state-in-effect
    setStorageAvailable(writeSnapshot(state))
  }, [state])
  const saveSession = useCallback((session) => dispatch({ type: 'saveSession', session }), [])
  const value = useMemo(() => {
    const player = (id) => state.players.find((p) => p.id === id) ?? null
    return {
      ...state,
      saveSession,
      storageAvailable,
      earlierClips: state.enteredClips.map((clip) => clip.prints),
      me: player(ME),
      player,
      // Players sorted by a stat, best first.
      ranked: (key = 'elo') => [...state.players].sort((a, b) => b[key] - a[key]),
      giveKudos: (postId) => dispatch({ type: 'kudos', postId }),
      // A post's comments: the team's, then yours, oldest first.
      commentsFor: (post) => [
        ...(post.comments ?? []),
        ...(state.myComments[post.id] ?? []).map((c, i) => ({ id: c.id ?? `m${i}`, playerId: ME, text: c.text, at: c.at, replyTo: c.replyTo })),
      ],
      addComment: (postId, text, replyTo = null) => dispatch({ type: 'comment', postId, text, replyTo, at: Date.now() }),
      nudge: (playerId) => dispatch({ type: 'nudge', playerId }),
      challenge: (opponent, mode, task = randomTask()) => dispatch({ type: 'challenge', opponent, mode, task }),
      answerDuel: (duelId, entry) => dispatch({ type: 'answerDuel', duelId, entry, at: Date.now() }),
      share: (post) => dispatch({ type: 'share', post }),
      checkIn: () => dispatch({ type: 'checkIn', at: Date.now() }),
      checkOut: () => dispatch({ type: 'checkIn', at: null }),
      expireCheckIns: (now) => dispatch({ type: 'expireCheckIns', now }),
      clearToast: () => dispatch({ type: 'clearToast' }),
    }
  }, [state, saveSession, storageAvailable])
  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSocial() {
  const value = useContext(SocialContext)
  if (!value) throw new Error('useSocial must be used inside SocialProvider')
  return value
}
