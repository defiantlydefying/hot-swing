import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// Run the real frame-reading code with a deterministic video and detector.
// No camera, model download or GPU is required for these lifecycle checks.
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-tests-video',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
  plugins: [{
    name: 'test-pose-detector',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === './poseLandmarker' && importer?.endsWith('/pose/analyzeVideo.js')) {
        return '\0test-pose-detector'
      }
      if (source === './playerFocus' && importer?.endsWith('/pose/analyzeVideo.js')) return '\0test-player-focus'
    },
    load(id) {
      if (id === '\0test-pose-detector') {
        return `export async function getPoseLandmarker(mode) {
          if (mode === 'IMAGE' && globalThis.testFocusUnavailable) throw new Error('Locator unavailable');
          return globalThis.testPoseDetector
        }`
      }
      if (id === '\0test-player-focus') return `
        export function locatePlayer() { globalThis.testPlayerFocus.calls++; return globalThis.testPlayerFocus.crop }
        export function focusFromLandmarks() { return null }
      `
    },
  }],
})
const { analyzeVideo } = await server.ssrLoadModule('/src/pose/analyzeVideo.js')
const { styleScore, swingSummary } = await server.ssrLoadModule('/src/analysis/scoring.js')
const { findSwings } = await server.ssrLoadModule('/src/analysis/motion.js')
const { swingPhase, drawArcadeOverlay } = await server.ssrLoadModule('/src/components/arcadeOverlay.js')
const { motionTrail } = await server.ssrLoadModule('/src/components/motionTrail.js')
const originalDocument = globalThis.document
globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {} }) }) }
after(async () => {
  await server.close()
  if (originalDocument === undefined) delete globalThis.document
  else globalThis.document = originalDocument
  delete globalThis.testPoseDetector
  delete globalThis.testPlayerFocus
  delete globalThis.testFocusUnavailable
})

class Video extends EventTarget {
  duration = 1
  readyState = 2
  seeking = false
  time = 0
  seeks = []
  stalled = false
  get currentTime() { return this.time }
  set currentTime(time) {
    this.time = time
    this.seeks.push(time)
    if (!this.stalled) queueMicrotask(() => this.dispatchEvent(new Event('seeked')))
  }
  pause() {}
}

function detector(detect = () => ({ landmarks: [], worldLandmarks: [] })) {
  globalThis.testPoseDetector = { detectForVideo: detect }
}

test('reads fallback frames in order', async () => {
  detector()
  const video = new Video()
  const frames = await analyzeVideo(video, 4)
  assert.deepEqual(frames.map((frame) => frame.time), [0.125, 0.375, 0.625, 0.875])
  assert.deepEqual(video.seeks, frames.map((frame) => frame.time))
})

test('aborting a pending seek rejects without detecting a frame', async () => {
  let detections = 0
  detector(() => { detections++; return { landmarks: [], worldLandmarks: [] } })
  const video = new Video()
  video.stalled = true
  const abort = new AbortController()
  const pending = analyzeVideo(video, 4, { signal: abort.signal })
  setTimeout(() => abort.abort(), 0)
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(detections, 0)
})

test('playback can start at the current time and detector errors stop callbacks', async () => {
  detector(() => { throw new Error('Detector failed') })
  const video = new Video()
  let callback
  let cancelled = false
  video.requestVideoFrameCallback = (next) => { callback = next; return 1 }
  video.cancelVideoFrameCallback = () => { cancelled = true }
  video.play = async () => { queueMicrotask(() => callback(0, { mediaTime: 0 })) }
  await assert.rejects(analyzeVideo(video, 4), /Detector failed/)
  assert.deepEqual(video.seeks, [])
  assert.equal(cancelled, true)
})

test('aborted analysis never starts playback or inference', async () => {
  let detections = 0
  detector(() => { detections++ })
  const abort = new AbortController()
  abort.abort()
  const video = new Video()
  await assert.rejects(analyzeVideo(video, 4, { signal: abort.signal }), { name: 'AbortError' })
  assert.equal(detections, 0)
  assert.deepEqual(video.seeks, [])
})

test('analysis automatically acquires a player crop and maps detections to source coordinates', async () => {
  const landmarks = Array.from({ length:33 }, () => ({ x:.5,y:.5,visibility:1 }))
  detector(() => ({ landmarks:[landmarks],worldLandmarks:[landmarks] }))
  const video = new Video()
  video.videoWidth = 1920; video.videoHeight = 1080
  const crop = { x:600,y:200,w:600,h:600 }
  globalThis.testPlayerFocus = { crop,calls:0 }
  let focuses = 0
  const frames = await analyzeVideo(video,4,{ onFocus: () => focuses++ })
  assert.equal(focuses,1)
  assert.equal(globalThis.testPlayerFocus.calls,1)
  assert.deepEqual(frames[0].crop,crop)
  assert.equal(frames[0].landmarks[16].x,900/1920)
  assert.equal(frames[0].landmarks[16].y,500/1080)
})

test('manual player focus and crops carried from the scan bypass automatic acquisition', async () => {
  detector()
  globalThis.testPlayerFocus = { crop:null,calls:0 }
  for (const options of [{ playerBox:{x:500,y:200,w:300,h:400} }, { startCrop:{x:500,y:200,w:600,h:600} }]) {
    const video = new Video()
    video.videoWidth = 1920; video.videoHeight = 1080
    const frames = await analyzeVideo(video,4,options)
    assert.ok(frames[0].crop)
  }
  assert.equal(globalThis.testPlayerFocus.calls,0)
})

test('full-frame analysis still works if the optional automatic locator cannot load', async () => {
  detector()
  const video = new Video()
  video.videoWidth = 1920; video.videoHeight = 1080
  globalThis.testFocusUnavailable = true
  try {
    const frames = await analyzeVideo(video,4)
    assert.equal(frames.length,4)
    assert.equal(frames[0].crop,null)
  } finally { delete globalThis.testFocusUnavailable }
})

const trackedSwing = {
  swing: { startIndex: 0, endIndex: 59 },
  motion: { contactTime: 1 },
  playerCoverage: 1,
  armCoverage: 1,
  metricCoverage: { knee: 1, rotation: 1, finish: 1 },
  lowestKneeAngle: 145,
  maxSeparation: 30,
  finishHeight: 0.4,
}

test('game points stay bounded and the total matches the visible breakdown', () => {
  for (const values of [
    { lowestKneeAngle: 180, maxSeparation: 0, finishHeight: -1 },
    {},
    { lowestKneeAngle: 90, maxSeparation: 120, finishHeight: 2 },
  ]) {
    const score = styleScore({ ...trackedSwing, ...values })
    assert.ok(score.total >= 0 && score.total <= 100)
    assert.equal(score.total, score.parts.reduce((sum, part) => sum + part.points, 0))
    assert.equal(score.reason, null)
  }
})

test('missing and non-finite measurements withhold the total instead of penalizing the player', () => {
  assert.equal(styleScore(null), null)
  for (const key of ['lowestKneeAngle', 'maxSeparation', 'finishHeight']) {
    for (const missing of [null, undefined, NaN, Infinity]) {
      const score = styleScore({ ...trackedSwing, [key]: missing })
      assert.equal(score.total, null)
      assert.equal(score.parts.filter((part) => part.points === null).length, 1)
      assert.ok(score.reason)
    }
  }
})

test('poor body or metric coverage, absent swings and missing finishes cannot earn a total', () => {
  for (const patch of [
    { playerCoverage: 0.4 },
    { armCoverage: 0.4 },
    { metricCoverage: { knee: 0.4, rotation: 1, finish: 1 } },
    { metricCoverage: { knee: 1, rotation: 1, finish: 0 } },
    { swing: null },
    { motion: null },
  ]) {
    const score = styleScore({ ...trackedSwing, ...patch })
    assert.equal(score.total, null)
    assert.ok(score.reason)
  }
})

test('moving contact to the last swing frame withholds finish points', () => {
  const frames = Array.from({ length: 60 }, (_, i) => {
    const worldLandmarks = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }))
    worldLandmarks[24] = { x: 0, y: 0.5, z: 0, visibility: 1 }
    worldLandmarks[16] = { x: Math.sin(i / 6) * 0.3, y: -0.2, z: 0, visibility: 1 }
    return {
      time: i / 30,
      landmarks: worldLandmarks.map(() => ({ x: 0.5, y: 0.5 })),
      worldLandmarks,
    }
  })
  const automatic = swingSummary(frames, 'right', 30)
  assert.ok(automatic.motion)
  assert.ok(automatic.metricCoverage.finish > 0)
  const manual = swingSummary(frames, 'right', 30, { contactIndex: automatic.swing.endIndex })
  assert.equal(manual.motion.contactIsManual, true)
  assert.equal(manual.finishHeight, null)
  assert.equal(manual.metricCoverage.finish, 0)
  assert.equal(styleScore(manual).total, null)
})

test('a motionless tracked player does not count as a swing', () => {
  const frames = Array.from({ length: 60 }, (_, i) => ({
    time: i / 30,
    landmarks: Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 })),
    worldLandmarks: Array.from({ length: 33 }, () => ({ x: 0.3, y: 0.2, z: 0.1, visibility: 1 })),
  }))
  assert.deepEqual(findSwings(frames, 'right', 30), [])
  assert.equal(styleScore(swingSummary(frames, 'right', 30)).total, null)
})

test('arcade phase uses video time and distinguishes manual contact from estimated peak', () => {
  const motion = { contactTime: 2, contactIsManual: false }
  assert.equal(swingPhase(1, motion), 'LOAD UP')
  assert.equal(swingPhase(2, motion), 'PEAK SPEED')
  assert.equal(swingPhase(3, motion), 'FOLLOW THROUGH')
  assert.equal(swingPhase(2, { ...motion, contactIsManual: true }), 'CONTACT')
  assert.equal(swingPhase(2.2, motion, 4), 'PEAK SPEED')
  assert.equal(swingPhase(2, null), null)
})

test('motion trails use elapsed action time, scale with slow-mo, and stay bounded', () => {
  const frames = Array.from({ length: 300 }, (_, i) => ({
    time: i / 100,
    landmarks: Array.from({ length: 33 }, () => ({ x: i / 1000, y: 0.5 })),
    worldLandmarks: Array.from({ length: 33 }, () => ({ visibility: 1 })),
  }))
  const normal = motionTrail(frames, 200, 'right', 1)
  const slow = motionTrail(frames, 200, 'right', 4)
  assert.ok(normal[0].x >= 0.135 && normal[0].x <= 0.136)
  assert.ok(slow[0].x < normal[0].x)
  assert.equal(slow.at(-1).x, 0.2)
  assert.ok(slow.length <= 100)
  frames[195].landmarks = null
  assert.ok(motionTrail(frames, 200, 'right', 1).includes(null))
})

test('HUD readouts keep their positions and values as the tracked body moves', () => {
  const render = (position, time, kneeAngle) => {
    const text = []
    const noop = () => {}
    const ctx = { canvas: { width: 960, height: 540 }, save: noop, restore: noop,
      beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop, arc: noop,
      fillRect: noop, strokeRect: noop, fillText: (...args) => text.push(args) }
    const frame = { time, landmarks: Array.from({ length: 33 }, () => ({ x: position, y: 0.5 })),
      worldLandmarks: Array.from({ length: 33 }, () => ({ visibility: 1 })) }
    drawArcadeOverlay(ctx, { frame, metrics: { kneeAngle }, handedness: 'right',
      summary: { lowestKneeAngle: 132, maxSeparation: 31 }, score: { total: 76 },
      motion: { contactTime: 1, wristSpeedMph: 28 }, slowMotion: 1, swingNumber: 1 })
    return text.filter(([value]) => value !== 'LOAD UP' && value !== 'FOLLOW THROUGH')
  }
  assert.deepEqual(render(0.3, 0.5, 132), render(0.7, 1.5, 170))
})
