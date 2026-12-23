import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// The source uses extensionless imports, so load it through Vite.
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-tests-session',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
})
const { sessionScore } = await server.ssrLoadModule('/src/analysis/scoring.js')
after(() => server.close())

const parts = (turn, legs, path) => [
  { id: 'turn', label: 'Body turn', max: 35, points: turn },
  { id: 'legs', label: 'Leg drive', max: 35, points: legs },
  { id: 'path', label: 'Swing path', max: 30, points: path },
]
const score = (total, p) => ({ total, parts: p })

test('averages only the swings that earned a total', () => {
  const session = sessionScore(
    [score(70, parts(20, 25, 25)), score(null, parts(null, 20, 10)), score(80, parts(30, 25, 25))],
    [{ motion: { wristSpeedMph: 20 } }, null, { motion: { wristSpeedMph: 30 } }],
  )
  assert.equal(session.total, 75)
  assert.equal(session.scored, 2)
  assert.equal(session.swings, 3)
  assert.deepEqual(session.best, { index: 2, total: 80 })
  assert.deepEqual(session.perSwing, [70, null, 80])
  assert.equal(session.parts.find((p) => p.id === 'turn').points, 25)
  assert.equal(session.wristSpeed.average, 25)
  assert.equal(session.wristSpeed.top, 30)
  // Fewer than 3 scored swings: too few to judge consistency.
  assert.equal(session.consistency, null)
})

test('the focus is the part with the lowest share of its points', () => {
  const session = sessionScore([score(60, parts(30, 10, 25))])
  assert.equal(session.focus.id, 'legs')
})

test('no scored swings means no total, best or focus', () => {
  const session = sessionScore([score(null, parts(null, null, null)), null])
  assert.equal(session.total, null)
  assert.equal(session.best, null)
  assert.equal(session.focus, null)
  assert.equal(session.scored, 0)
  assert.equal(session.swings, 2)
})

const swingAt = (pathAngle, contactFront, turnSpeed) => ({ motion: { pathAngle }, technique: { contactFront, turnSpeed } })

test('consistency is high for alike swings and lower for scattered ones', () => {
  const scores = [score(70, parts(20, 25, 25)), score(72, parts(20, 25, 25)), score(71, parts(20, 25, 25))]
  const alike = sessionScore(scores, [swingAt(20, 0.3, 600), swingAt(21, 0.31, 610), swingAt(19, 0.29, 590)])
  const scattered = sessionScore(scores, [swingAt(0, -0.2, 300), swingAt(35, 0.5, 800), swingAt(15, 0.1, 500)])
  assert.ok(alike.consistency > 90, `alike ${alike.consistency}`)
  assert.ok(scattered.consistency < alike.consistency - 30, `scattered ${scattered.consistency}`)
})

test('slow moves that are not full strokes are left out', () => {
  const swing = (mph, turn) => ({ motion: { wristSpeedMph: mph }, technique: { turnSpeed: turn }, racket: { speedMph: mph * 1.5 } })
  const session = sessionScore(
    [score(80, parts(30, 25, 25)), score(60, parts(20, 20, 20)), score(82, parts(30, 26, 26)), score(78, parts(28, 25, 25))],
    [swing(30, 700), swing(8, 650), swing(32, 720), swing(29, 300)],
  )
  assert.deepEqual(session.skipped, [1, 3])
  assert.equal(session.scored, 2)
  assert.equal(session.total, 81)
  assert.equal(session.racketSpeed.top, 48)
  assert.equal(session.racketSpeed.swings, 2)
})
