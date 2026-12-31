import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'
import { compactSession, readSnapshot, SNAPSHOT_KEY, writeSnapshot } from '../src/social/persistence.js'

const server = await createServer({ configFile: false, server: { middlewareMode: true, ws: false, watch: null } })
const { initialState, reducer, ON_COURT_LIMIT_MS } = await server.ssrLoadModule('/src/social/state.js')
const data = new Map()
const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
const now = 1800000000000
const session = { id: 'run1', at: now, fileName: 'practice.mov', swings: 3, scored: 3, score: 83, racketSpeed: 67, handSpeed: 30, focus: 'Body turn', feedback: 'Turn through the shot.' }
beforeEach(() => { data.clear(); globalThis.localStorage = storage })
after(async () => { delete globalThis.localStorage; await server.close() })

test('posts, kudos, comments, sessions and ratings survive a refresh without double counting', () => {
  let state = initialState(now)
  state = reducer(state, { type: 'saveSession', session })
  state = reducer(state, { type: 'share', post: { score: 83, swings: 3, stats: { speed: 67 }, pose: 'contact' } })
  const id = state.posts[0].id
  state = reducer(state, { type: 'kudos', postId: id })
  state = reducer(state, { type: 'comment', postId: id, text: 'Nice!', at: now })
  assert.equal(writeSnapshot(state), true)
  const restored = initialState(now + 1000)
  assert.deepEqual(restored.posts, state.posts)
  assert.equal(restored.posts[0].kudos, 1)
  assert.equal(restored.myComments[id][0].text, 'Nice!')
  assert.equal(restored.sessions[0].score, 83)
  assert.equal(restored.players.find((p) => p.id === 'you').bestScore, 83)
  assert.equal(restored.players.find((p) => p.id === 'you').topSpeed, 67)
  const undone = reducer(restored, { type: 'kudos', postId: id })
  assert.equal(undone.posts[0].kudos, 0)
})

test('duel outcome, ELO and clip-reuse record persist in the same snapshot', () => {
  const state = initialState(now)
  const entry = { complete: true, stats: { score: 91, speed: 70, speedKind: 'racket', turn: 700, legs: 350, path: 20 }, prints: [] }
  const settled = reducer(state, { type: 'answerDuel', duelId: 'd1', entry, at: now })
  assert.equal(settled.duels.find((d) => d.id === 'd1').status, 'done')
  assert.equal(settled.enteredClips[0].duelId, 'd1')
  assert.notEqual(settled.players[0].elo, state.players[0].elo)
  assert.equal(writeSnapshot(settled), true)
  const restored = initialState(now + 1000)
  assert.deepEqual(restored.duels, settled.duels)
  assert.equal(restored.players[0].elo, settled.players[0].elo)
  assert.deepEqual(restored.enteredClips, settled.enteredClips)
  assert.equal(reducer(restored, { type: 'answerDuel', duelId: 'd1', entry }), restored)
})

test('session history stores bounded summaries, keeps zero values, and updates a run once', () => {
  const compact = compactSession({ ...session, score: 0, handSpeed: 0, videoUrl: 'blob:private', frames: ['large poses'] })
  assert.equal(compact.score, 0)
  assert.equal(compact.handSpeed, 0)
  assert.equal(compact.videoUrl, undefined)
  assert.equal(compact.frames, undefined)
  let state = initialState(now)
  for (let i = 0; i < 55; i++) state = reducer(state, { type: 'saveSession', session: { ...session, id: `run${i}` } })
  assert.equal(state.sessions.length, 50)
  const same = reducer(state, { type: 'saveSession', session: { ...session, id: 'run54' } })
  assert.equal(same, state)
  state = reducer(state, { type: 'saveSession', session: { ...session, id: 'run54', score: 84 } })
  assert.equal(state.sessions.length, 50)
  assert.equal(state.sessions[0].score, 84)
  const handOnly = reducer(state, { type: 'saveSession', session: { ...session, id: 'hand', racketSpeed: null, handSpeed: 99 } })
  assert.equal(handOnly.players[0].topSpeed, 67)
})

test('legacy comments, kudos, check-ins and duel prints migrate without losing them', () => {
  storage.setItem('hot-swing:kudos', JSON.stringify({ p1: true }))
  storage.setItem('hot-swing:comments', JSON.stringify({ p1: [{ text: 'Before upgrade', at: now }] }))
  storage.setItem('hot-swing:on-court', String(now - 500))
  storage.setItem('hot-swing:duel-prints', JSON.stringify([{ duelId: 'old', prints: [] }]))
  const old = initialState(now)
  assert.equal(old.posts.find((p) => p.id === 'p1').kudos, 7)
  assert.equal(writeSnapshot(old), true)
  const migrated = initialState(now + 1000)
  assert.equal(migrated.posts.find((p) => p.id === 'p1').kudos, 7)
  assert.equal(migrated.myComments.p1[0].text, 'Before upgrade')
  assert.equal(migrated.enteredClips[0].duelId, 'old')
  assert.equal(migrated.players[0].onCourt, now - 500)
  assert.equal(initialState(now + ON_COURT_LIMIT_MS).players[0].onCourt, null)
})

test('corrupt, incompatible and unavailable storage cannot break the app', () => {
  for (const value of ['{', '{}', '{"version":99}', '{"version":1,"players":[]}']) {
    storage.setItem(SNAPSHOT_KEY, value)
    assert.equal(readSnapshot(), null)
    assert.equal(initialState(now).sessions.length, 0)
  }
  const blocked = { getItem() { throw Error('blocked') }, setItem() { throw Error('full') } }
  assert.equal(readSnapshot(blocked), null)
  assert.equal(writeSnapshot(initialState(now), blocked), false)
})
