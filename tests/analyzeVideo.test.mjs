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
const { swingTechnique } = await server.ssrLoadModule('/src/analysis/technique.js')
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
  motion: { contactTime: 1, pathAngle: 25 },
  playerCoverage: 1,
  armCoverage: 1,
  metricCoverage: { turn: 1, legs: 1, path: 1, contact: 1 },
  technique: { turnSpeed: 600, legDrive: 300, contactFront: 0.3 },
}

test('game points stay bounded and the total matches the visible breakdown', () => {
  for (const patch of [
    { technique: { turnSpeed: 0, legDrive: 0, contactFront: -1 }, motion: { contactTime: 1, pathAngle: -60 } },
    {},
    { technique: { turnSpeed: 3000, legDrive: 2000, contactFront: 3 }, motion: { contactTime: 1, pathAngle: 90 } },
  ]) {
    const score = styleScore({ ...trackedSwing, ...patch })
    assert.ok(score.total >= 0 && score.total <= 100)
    assert.equal(score.total, score.parts.reduce((sum, part) => sum + part.points, 0))
    assert.equal(score.reason, null)
  }
})

test('the swing path earns full points in the topspin range and less when flat or too steep', () => {
  const pathPoints = (pathAngle) =>
    styleScore({ ...trackedSwing, motion: { contactTime: 1, pathAngle } }).parts.find((p) => p.id === 'path').points
  assert.equal(pathPoints(25), 25)
  assert.ok(pathPoints(5) < 25 && pathPoints(5) > 0)
  assert.equal(pathPoints(-20), 0)
  assert.ok(pathPoints(55) < 25)
})

test('a part that could not be measured is left out, not counted as zero', () => {
  assert.equal(styleScore(null), null)
  const full = styleScore(trackedSwing)
  for (const key of ['turnSpeed', 'legDrive', 'contactFront']) {
    for (const missing of [null, undefined, NaN, Infinity]) {
      const score = styleScore({ ...trackedSwing, technique: { ...trackedSwing.technique, [key]: missing } })
      const gone = score.parts.filter((part) => part.points === null)
      assert.equal(gone.length, 1)
      const rest = score.parts.filter((part) => part.points !== null)
      const expected = Math.round(rest.reduce((s, p) => s + p.points, 0) / rest.reduce((s, p) => s + p.max, 0) * 100)
      assert.equal(score.total, expected)
      assert.equal(score.confidence, 'low')
      assert.deepEqual(score.missing, [gone[0].label])
      assert.ok(score.note)
    }
  }
  assert.equal(full.note, null)
})

test('one part out of view still scores, as rough', () => {
  for (const metricCoverage of [{ turn: 0.4, legs: 1, path: 1, contact: 1 }, { turn: 1, legs: 0, path: 1, contact: 1 }]) {
    const score = styleScore({ ...trackedSwing, metricCoverage })
    assert.ok(Number.isFinite(score.total))
    assert.equal(score.confidence, 'low')
    assert.equal(score.missing.length, 1)
  }
})

test('with most parts out of view there is no score', () => {
  const score = styleScore({ ...trackedSwing, technique: { ...trackedSwing.technique, turnSpeed: null, legDrive: null } })
  assert.equal(score.total, null)
  assert.ok(score.reason)
})

test('poor body or metric coverage and absent swings cannot earn a total', () => {
  for (const patch of [
    { playerCoverage: 0.4 },
    { armCoverage: 0.4 },
    { metricCoverage: { turn: 0.4, legs: 0.2, path: 1, contact: 1 } },
    { swing: null },
    { motion: null },
  ]) {
    const score = styleScore({ ...trackedSwing, ...patch })
    assert.equal(score.total, null)
    assert.ok(score.reason)
  }
})

test('patchy but usable tracking still scores, marked as rough', () => {
  assert.equal(styleScore(trackedSwing).confidence, 'high')
  for (const patch of [
    { armCoverage: 0.6 },
    { playerCoverage: 0.55 },
    { metricCoverage: { turn: 1, legs: 0.6, path: 1, contact: 1 } },
  ]) {
    const score = styleScore({ ...trackedSwing, ...patch })
    assert.ok(Number.isFinite(score.total))
    assert.equal(score.confidence, 'low')
  }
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

// A synthetic right-handed player at 60 fps. Over frames 30–60 the
// shoulders turn 90° in half a second (180°/s) toward the shot, the right knee straightens
// from 120° to 170°, and the hand moves forward from behind to ahead of the hips.
function syntheticSwing({ handEndsAt = 0.3 } = {}) {
  const fps = 60
  return Array.from({ length: 90 }, (_, i) => {
    const p = Math.min(1, Math.max(0, (i - 30) / 30))
    const w = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }))
    const turn = (p * Math.PI) / 2
    w[11] = { x: -0.2 * Math.cos(turn), y: -0.5, z: -0.2 * Math.sin(turn), visibility: 1 }
    w[12] = { x: 0.2 * Math.cos(turn), y: -0.5, z: 0.2 * Math.sin(turn), visibility: 1 }
    w[23] = { x: -0.15, y: 0, z: 0, visibility: 1 }
    w[24] = { x: 0.15, y: 0, z: 0, visibility: 1 }
    const knee = ((120 + 50 * p) * Math.PI) / 180
    for (const [hip, k, ankle, x] of [[23, 25, 27, -0.15], [24, 26, 28, 0.15]]) {
      w[hip] = { x, y: 0, z: 0, visibility: 1 }
      w[k] = { x, y: 0.45, z: 0, visibility: 1 }
      // The right leg straightens; the left stays bent.
      const a = hip === 24 ? knee : (120 * Math.PI) / 180
      w[ankle] = { x, y: 0.45 - 0.45 * Math.cos(a), z: 0.45 * Math.sin(a), visibility: 1 }
    }
    w[14] = { x: 0.3, y: -0.3, z: 0, visibility: 1 }
    w[16] = { x: 0.4, y: -0.2, z: -0.3 + (handEndsAt + 0.3) * p, visibility: 1 }
    return { time: i / fps, landmarks: w.map(() => ({ x: 0.5, y: 0.5 })), worldLandmarks: w }
  })
}

test('technique measures the turn speed, leg drive and contact point', () => {
  const frames = syntheticSwing()
  const motion = { contactIndex: 58, fastestIndex: 58 }
  const t = swingTechnique(frames, 'right', 60, { swing: { startIndex: 0, endIndex: 89 }, motion })
  assert.ok(Math.abs(t.turnSpeed - 180) < 20, `turn ${t.turnSpeed}`)
  assert.ok(Math.abs(t.legDrive - 100) < 15, `legs ${t.legDrive}`)
  // The hand is 0.3 m ahead of the hips; the torso is 0.5 m long.
  assert.ok(t.contactFront > 0.4 && t.contactFront < 0.75, `front ${t.contactFront}`)
  assert.ok(t.coverage.turn > 0.95)
})

test('a hand behind the hips at contact measures as behind', () => {
  const t = swingTechnique(syntheticSwing({ handEndsAt: -0.1 }), 'right', 60, {
    swing: { startIndex: 0, endIndex: 89 },
    motion: { contactIndex: 58, fastestIndex: 58 },
  })
  assert.ok(t.contactFront < 0, `front ${t.contactFront}`)
})

test('slow motion clips report real-time speeds', () => {
  const t = swingTechnique(syntheticSwing(), 'right', 60, {
    swing: { startIndex: 0, endIndex: 89 },
    motion: { contactIndex: 58, fastestIndex: 58 },
    slowMotion: 2,
  })
  assert.ok(Math.abs(t.turnSpeed - 360) < 40, `turn ${t.turnSpeed}`)
})

test('a slice is scored on a downward path instead of losing its path points', () => {
  const slice = { ...trackedSwing, motion: { ...trackedSwing.motion, pathAngle: -20, pathType: 'slice' }, stroke: { side: 'backhand', slice: true } }
  const flatMiss = { ...trackedSwing, motion: { ...trackedSwing.motion, pathAngle: -5, pathType: 'slice' }, stroke: { side: 'backhand', slice: true } }
  assert.equal(styleScore(slice).parts.find((p) => p.id === 'path').points, 25)
  assert.equal(styleScore(flatMiss).parts.find((p) => p.id === 'path').points, 0)
})
