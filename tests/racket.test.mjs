import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// The source uses extensionless imports, so load it through Vite.
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-tests-racket',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
})
const { racketSpeed, SWEET_SPOT_METERS } = await server.ssrLoadModule('/src/analysis/racket.js')
after(() => server.close())

// A still player whose racket swings around the right hand at `spin`
// radians per second. In the image the torso is 0.5 tall and in the world
// 0.5 m, so one image unit is one meter. `seen` decides in which frames the
// detector finds the racket.
function spinningRacket({ spin = 20, seen = () => true, fps = 60 } = {}) {
  return Array.from({ length: 40 }, (_, i) => {
    const time = i / fps
    const image = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }))
    const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }))
    image[11] = { x: 0.45, y: 0.2 }
    image[12] = { x: 0.55, y: 0.2 }
    image[23] = { x: 0.45, y: 0.7 }
    image[24] = { x: 0.55, y: 0.7 }
    world[11] = { x: -0.1, y: -0.5, z: 0, visibility: 1 }
    world[12] = { x: 0.1, y: -0.5, z: 0, visibility: 1 }
    world[23] = { x: -0.1, y: 0, z: 0, visibility: 1 }
    world[24] = { x: 0.1, y: 0, z: 0, visibility: 1 }
    const angle = spin * time
    const tip = { x: 0.5 + 0.3 * Math.cos(angle), y: 0.5 + 0.3 * Math.sin(angle) }
    const rackets = seen(i)
      ? [{ x0: Math.min(0.5, tip.x), y0: Math.min(0.5, tip.y), x1: Math.max(0.5, tip.x), y1: Math.max(0.5, tip.y), score: 0.4 }]
      : []
    return { time, aspectRatio: 1, landmarks: image, worldLandmarks: world, rackets }
  })
}

test('racket speed is the sweet spot speed around the hand', () => {
  const result = racketSpeed(spinningRacket(), 'right', 60, { motion: { contactIndex: 20 } })
  const expected = 20 * SWEET_SPOT_METERS * 2.23694
  assert.ok(Math.abs(result.speedMph - expected) / expected < 0.05, `${result.speedMph} vs ${expected}`)
  assert.equal(result.coverage, 1)
  assert.equal(result.tips.filter(Boolean).length, 40)
})

test('short gaps in detection are filled in', () => {
  const result = racketSpeed(spinningRacket({ seen: (i) => i % 2 === 0 }), 'right', 60, { motion: { contactIndex: 20 } })
  const expected = 20 * SWEET_SPOT_METERS * 2.23694
  assert.ok(Math.abs(result.speedMph - expected) / expected < 0.05, `${result.speedMph} vs ${expected}`)
})

test('no racket speed when the racket was rarely found near contact', () => {
  const result = racketSpeed(spinningRacket({ seen: (i) => i % 6 === 0 }), 'right', 60, { motion: { contactIndex: 20 } })
  assert.equal(result.speedMph, null)
  assert.equal(racketSpeed(spinningRacket(), 'right', 60, {}), null)
})

test('slow motion clips report real-time racket speed', () => {
  const result = racketSpeed(spinningRacket(), 'right', 60, { motion: { contactIndex: 20 }, slowMotion: 2 })
  const expected = 40 * SWEET_SPOT_METERS * 2.23694
  assert.ok(Math.abs(result.speedMph - expected) / expected < 0.05, `${result.speedMph} vs ${expected}`)
})
