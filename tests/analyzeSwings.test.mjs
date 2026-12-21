import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-tests-swings',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
  plugins: [{
    name: 'scan-fixtures',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer?.endsWith('/pose/analyzeSwings.js')) return
      if (source === './analyzeVideo') return '\0scan-video'
      if (source === './hiddenVideo') return '\0scan-hidden-video'
      if (source === '../analysis/motion') return '\0scan-motion'
    },
    load(id) {
      if (id === '\0scan-video') return `
        export async function analyzeVideo(video, fps, options) {
          globalThis.scanFixture.calls.push({ fps, options });
          options.signal?.throwIfAborted();
          return [{ time: 1, crop: null, landmarks: [], scanFps: fps }];
        }`
      if (id === '\0scan-hidden-video') return `
        export async function loadHiddenVideo() {
          return { video: { duration: 20 }, dispose() { globalThis.scanFixture.disposed++ } };
        }`
      if (id === '\0scan-motion') return `
        export const SWING_AFTER_SECONDS = 0.6;
        export const SWING_BEFORE_SECONDS = 0.8;
        export function findSwings(frames) {
          if (globalThis.scanFixture.missFast && frames[0].scanFps <= 6) return [];
          return [{ peakIndex: 0, startIndex: 0, endIndex: 0 }];
        }
      `
    },
  }],
})
const { analyzeSwings, scanFrameRate } = await server.ssrLoadModule('/src/pose/analyzeSwings.js')
beforeEach(() => { globalThis.scanFixture = { calls: [], disposed: 0 } })
after(async () => { await server.close(); delete globalThis.scanFixture })

test('slow motion reduces scan work without lowering real-action sample density', () => {
  assert.equal(scanFrameRate(60, 1), 6)
  assert.equal(scanFrameRate(60, 4), 1.5)
  assert.equal(scanFrameRate(60, 8) * 8, 6)
  assert.equal(scanFrameRate(60, 1, 'thorough'), 10)
  assert.equal(scanFrameRate(5, 1), 5)
})

test('only the search pass gets faster playback; swing refinement keeps full frame rate', async () => {
  await analyzeSwings('clip', 60, { slowMotion: 4, videoFps: 60 })
  assert.equal(scanFixture.calls.length, 2)
  assert.equal(scanFixture.calls[0].fps, 1.5)
  assert.equal(scanFixture.calls[0].options.maxPlaybackRate, 8)
  assert.equal(scanFixture.calls[1].fps, 60)
  assert.equal(scanFixture.calls[1].options.maxPlaybackRate, undefined)
  assert.equal(scanFixture.disposed, 1)
})

test('same-range reanalysis reuses poses, but changed crop and range invalidate the cache', async () => {
  const scanCache = new Map()
  const options = { scanCache, videoFps: 30, range: { start: 0, end: 12 }, handedness: 'right' }
  await analyzeSwings('clip', 30, options)
  await analyzeSwings('clip', 30, { ...options, handedness: 'left' })
  assert.equal(scanFixture.calls.filter((call) => call.options.maxPlaybackRate === 8).length, 1)
  await analyzeSwings('clip', 30, { ...options, playerBox: { x: 0, y: 0, w: 100, h: 100 } })
  await analyzeSwings('clip', 30, { ...options, range: { start: 1, end: 13 } })
  assert.equal(scanFixture.calls.filter((call) => call.options.maxPlaybackRate === 8).length, 3)
  assert.equal(scanCache.size, 2)
})

test('cancellation never stores a partial scan and releases the hidden video', async () => {
  const scanCache = new Map()
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(analyzeSwings('clip', 30, { scanCache, signal: abort.signal }), { name: 'AbortError' })
  assert.equal(scanCache.size, 0)
  assert.equal(scanFixture.disposed, 1)
})

test('an empty fast search automatically retries with more samples and caches both passes', async () => {
  scanFixture.missFast = true
  const scanCache = new Map()
  const progress = []
  const result = await analyzeSwings('clip', 30, { scanCache, onProgress: (next) => progress.push(next) })
  assert.equal(result.length, 1)
  assert.deepEqual(scanFixture.calls.map((call) => call.fps), [6, 10, 30])
  assert.equal(scanCache.size, 2)
  await analyzeSwings('clip', 30, { scanCache, onProgress: (next) => progress.push(next) })
  assert.deepEqual(scanFixture.calls.map((call) => call.fps), [6, 10, 30, 30])
  assert.ok(progress.some((next) => next.checking && next.cached))
})
