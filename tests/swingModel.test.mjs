import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// The source uses extensionless imports, so load it through Vite.
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-tests-model',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
})
const { dailyRound, demoSwings, scoreSwing, swingPose, dateKey, ROUND_LENGTH } = await server.ssrLoadModule('/src/social/swingModel.js')
after(() => server.close())

const players = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, bestScore: 65 + i * 4 }))

test('modeled swings are scored by the real style score, so more turn scores higher', () => {
  const base = { turn: 400, legs: 250, path: 20, front: 0.7 }
  assert.ok(scoreSwing({ ...base, turn: 700 }).total > scoreSwing(base).total)
  assert.ok(scoreSwing({ ...base, legs: 380 }).total > scoreSwing(base).total)
})

test('the figure has every joint at every moment of the loop', () => {
  for (let t = 0; t <= 1; t += 0.05) {
    const pose = swingPose({ turn: 500, legs: 250, path: 20, front: 0.7 }, t)
    for (const joint of Object.values(pose)) assert.ok(joint.every(Number.isFinite))
  }
})

test('every day has a full round, the same for everyone, with fair questions', () => {
  const pool = demoSwings(players)
  for (let d = 1; d <= 28; d++) {
    const day = `2027-02-${String(d).padStart(2, '0')}`
    const round = dailyRound(pool, day)
    assert.equal(round.length, ROUND_LENGTH)
    assert.deepEqual(dailyRound(pool, day), round)
    for (const q of round) {
      if (q.kind === 'higher') {
        assert.notEqual(q.swings[0].playerId, q.swings[1].playerId)
        assert.ok(Math.abs(q.swings[0].score.total - q.swings[1].score.total) >= 6)
      } else {
        const shares = q.swing.score.parts.map((p) => p.points / p.max).sort((x, y) => x - y)
        assert.ok(shares[1] - shares[0] >= 0.15)
      }
    }
  }
  assert.match(dateKey(new Date(2027, 0, 5)), /^2027-01-05$/)
})
