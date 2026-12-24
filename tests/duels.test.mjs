import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// The source uses extensionless imports, so load it through Vite.
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-tests-duels',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
})
const { randomTask, matchTask, strokeKey, settleDuel, duelRecap, entryProblem, fairSpeeds, TASK_LENGTH } = await server.ssrLoadModule('/src/social/duels.js')
const { clipOverlap, isReusedClip, printSimilarity } = await server.ssrLoadModule('/src/analysis/fingerprint.js')
after(() => server.close())

test('a random task has the set length and only known strokes', () => {
  let seed = 1
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 50; i++) {
    const task = randomTask(random)
    assert.equal(task.length, TASK_LENGTH)
    assert.ok(task.every((k) => ['forehand', 'backhand', 'slice'].includes(k)))
  }
})

test('the task is matched in order, with other strokes in between allowed', () => {
  const strokes = ['forehand', 'backhand', 'forehand', 'slice'].map((key, index) => ({ index, key }))
  assert.deepEqual(matchTask(['forehand', 'slice'], strokes), [0, 3])
  assert.deepEqual(matchTask(['backhand', 'backhand'], strokes), [1, null])
  assert.deepEqual(matchTask(['slice', 'forehand'], strokes), [3, null])
})

test('a slice counts as a slice whichever side it was hit on', () => {
  assert.equal(strokeKey({ side: 'backhand', slice: true }), 'slice')
  assert.equal(strokeKey({ side: 'forehand', slice: false }), 'forehand')
  assert.equal(strokeKey({ side: null, slice: false }), null)
})

test('duels are settled on the mode’s stat and ratings move by equal amounts', () => {
  const a = { score: 70, speed: 60, turn: 600, legs: 300 }
  const b = { score: 80, speed: 55, turn: 650, legs: 280 }
  const style = settleDuel('style', a, b, 1200, 1200)
  assert.equal(style.result, 0)
  assert.equal(style.elo.a + style.elo.b, 0)
  assert.ok(style.elo.b > 0)
  assert.equal(settleDuel('speed', a, b, 1200, 1200).result, 1)
  assert.match(duelRecap('style', a, b, 'b', 'Maya'), /^You beat Maya, 80 to 70\./)
})

test('speed duels fall back to hand speed when either clip lost the racket', () => {
  const racket = { score: 70, speed: 60, speedKind: 'racket', handSpeed: 40 }
  const hand = { score: 70, speed: 45, speedKind: 'hand', handSpeed: 45 }
  // 60 mph of racket speed would beat 45 of hand speed; 40 vs 45 hand loses.
  assert.equal(settleDuel('speed', racket, hand, 1200, 1200).result, 0)
  const fair = fairSpeeds(racket, hand)
  assert.equal(fair.a.speed, 40)
  assert.equal(fair.a.speedKind, 'hand')
  assert.match(duelRecap('speed', racket, hand, 'b', 'Sam'), /^You beat Sam, 45 to 40\./)
  // Both racket: compared as they are.
  assert.equal(settleDuel('speed', racket, { ...racket, speed: 58 }, 1200, 1200).result, 1)
  // An old entry without a hand speed can't be converted, so it stays as is.
  assert.deepEqual(fairSpeeds({ speed: 60 }, hand), { a: { speed: 60 }, b: hand })
})

test('an entry needs the whole task, scored, in a fresh clip', () => {
  const prints = [0, 2.5, 5].map((time) => ({ time, print: [[1, -1, 1, -1]] }))
  const entry = { complete: true, stats: { score: 75 }, prints }
  assert.equal(entryProblem(entry, []), null)
  assert.ok(entryProblem({ ...entry, complete: false }, []))
  assert.ok(entryProblem({ ...entry, stats: { score: null } }, []))
  assert.ok(entryProblem(entry, [prints.map((p) => ({ ...p, time: p.time + 4 }))]))
})

// Fingerprints with one channel, a bump at a different place per stroke.
// Scaled to mean 0 and spread 1, like real fingerprints.
const bump = (at) => {
  const raw = Array.from({ length: 24 }, (_, s) => Math.exp(-((s - at) ** 2) / 8))
  const mean = raw.reduce((t, v) => t + v, 0) / raw.length
  const spread = Math.sqrt(raw.reduce((t, v) => t + (v - mean) ** 2, 0) / raw.length)
  return [raw.map((v) => (v - mean) / spread)]
}
test('a trimmed copy of a clip is caught; strokes that only look alike are not', () => {
  const clip = [3, 9, 15, 20].map((at, i) => ({ time: i * 2.4, print: bump(at) }))
  assert.ok(printSimilarity(clip[0].print, clip[0].print) > 0.99)
  // The same strokes, the clip trimmed by 1.1 s.
  const trimmed = clip.slice(1).map((s) => ({ ...s, time: s.time - 1.1 }))
  assert.ok(isReusedClip(trimmed, clip))
  // The same stroke shapes at different times: no consistent offset.
  const other = clip.map((s, i) => ({ ...s, time: [0.3, 2.0, 5.9, 6.4][i] }))
  assert.ok(clipOverlap(other, clip).matched < 3)
  assert.equal(isReusedClip(other, clip), false)
})
