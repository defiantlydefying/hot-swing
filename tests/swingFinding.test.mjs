import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// The source uses extensionless imports, so load it through Vite.
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-tests-finding',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
})
const { findSwings } = await server.ssrLoadModule('/src/analysis/motion.js')
after(() => server.close())

const FPS = 6
// A scan at FPS frames per second where the right wrist sweeps out and back
// once around each swing time; size sets how far (so how fast).
// hidden: a time where the arm drops out of view for half a second, its
// last reading before that sliding far off, as happens behind the body.
function scan(seconds, swings, hidden = null) {
  return Array.from({ length: seconds * FPS }, (_, i) => {
    const time = (i + 0.5) / FPS
    let x = 0.5
    for (const { at, size } of swings) if (Math.abs(time - at) < 0.25) x += size * (time < at ? -1 : 1)
    const gone = hidden !== null && time > hidden && time < hidden + 0.5
    if (hidden !== null && Math.abs(time - hidden) < 0.5 / FPS) x = 0.95
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
    landmarks[12] = { x: 0.5, y: 0.3, visibility: 1 }
    landmarks[24] = { x: 0.5, y: 0.6, visibility: 1 }
    landmarks[16] = { x, y: 0.45, visibility: gone ? 0 : 1 }
    return { time, landmarks, worldLandmarks: landmarks, aspectRatio: 1 }
  })
}

test('a drifting reading as the arm goes out of view no longer hides the real swings', () => {
  const swings = [2, 5, 8, 11, 14, 17].map((at) => ({ at, size: 0.12 }))
  const clean = findSwings(scan(20, swings), 'right', FPS)
  assert.equal(clean.length, 6)
  const glitched = findSwings(scan(20, swings, 9.6), 'right', FPS)
  assert.equal(glitched.length, 6)
})
