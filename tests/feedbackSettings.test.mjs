import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_PREFERENCES, PREFERENCES_KEY, readPreferences, writePreferences } from '../src/mobile/preferences.js'
import { createSoundPlayer } from '../src/mobile/sounds.js'

test('settings default to animations on and sound opt-in, and survive reload', () => {
  const data = new Map()
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
  assert.deepEqual(readPreferences(storage), DEFAULT_PREFERENCES)
  assert.equal(writePreferences({ animations: false, sound: true }, storage), true)
  assert.deepEqual(readPreferences(storage), { animations: false, sound: true })
  data.set(PREFERENCES_KEY, '{')
  assert.deepEqual(readPreferences(storage), DEFAULT_PREFERENCES)
  data.set(PREFERENCES_KEY, '{"animations":"false","sound":42}')
  assert.deepEqual(readPreferences(storage), DEFAULT_PREFERENCES)
})

test('blocked device storage does not crash settings', () => {
  const blocked = { getItem() { throw Error('Blocked') }, setItem() { throw Error('Full') } }
  assert.deepEqual(readPreferences(blocked), DEFAULT_PREFERENCES)
  assert.equal(writePreferences({ animations: false, sound: true }, blocked), false)
})

function fixture({ pending = false, broken = false, status = 200, local = false } = {}) {
  const state = { contexts: 0, requests: [], sources: [], gains: [], clock: 0, visible: true, resolve: [] }
  const context = {
    state: 'suspended', currentTime: 0, destination: {},
    async resume() { this.state = 'running' },
    async decodeAudioData() { return { duration: 0.2 } },
    createBufferSource() {
      const source = { started: false, stopped: false, stopAt: null, connect() {}, disconnect() {}, start() { this.started = true }, stop(at) { this.stopped = true; this.stopAt = at } }
      state.sources.push(source)
      return source
    },
    createGain() {
      return { connect() {}, disconnect() {}, gain: { value: 0.1, cancelScheduledValues() {}, setValueAtTime: (n) => state.gains.push(n), linearRampToValueAtTime: (n) => state.gains.push(n) } }
    },
  }
  const player = createSoundPlayer({
    createContext: () => { state.contexts++; return context },
    fetchAudio: (url) => {
      state.requests.push(url)
      const result = { ok: !broken && status === 200, status, arrayBuffer: async () => new ArrayBuffer(8) }
      return pending ? new Promise((resolve) => state.resolve.push(() => resolve(result))) : Promise.resolve(result)
    },
    now: () => state.clock,
    visible: () => state.visible,
    localAssets: () => local,
  })
  return { player, state, finish: () => state.resolve.forEach((resolve) => resolve()) }
}

test('sound off creates no audio context and makes no audio requests', async () => {
  const { player, state } = fixture()
  assert.equal(await player.unlock(), false)
  assert.equal(await player.play('tap'), false)
  assert.equal(state.contexts, 0)
  assert.equal(state.requests.length, 0)
})

test('an enabled user gesture unlocks real assets and plays at restrained gain', async () => {
  const { player, state } = fixture()
  player.setEnabled(true)
  assert.equal(await player.unlock(), true)
  assert.equal(state.requests.length, 3)
  assert.equal(await player.play('tap'), true)
  assert.equal(state.sources[0].started, true)
  assert.ok(Math.max(...state.gains) <= 0.16)
  player.setEnabled(false)
  assert.equal(state.sources[0].stopped, true)
  assert.equal(state.sources[0].stopAt, 0.02, 'muting allows a short fade instead of cutting the waveform')
  assert.equal(await player.play('ready'), false)
})

test('muting cancels cues still loading, even if sound is enabled again', async () => {
  const { player, state, finish } = fixture({ pending: true })
  player.setEnabled(true)
  await player.unlock()
  const queued = player.play('confirm')
  player.setEnabled(false)
  player.setEnabled(true)
  finish()
  assert.equal(await queued, false)
  assert.equal(state.sources.length, 0)
})

test('late loads and rapid taps cannot build a noisy backlog', async () => {
  const delayed = fixture({ pending: true })
  delayed.player.setEnabled(true)
  await delayed.player.unlock()
  const late = delayed.player.play('tap')
  delayed.state.clock = 400
  delayed.finish()
  assert.equal(await late, false)

  const { player, state } = fixture()
  player.setEnabled(true)
  await player.unlock()
  assert.equal(await player.play('tap'), true)
  assert.equal(await player.play('tap'), false)
  state.clock = 100
  assert.equal(await player.play('confirm'), true)
  assert.equal(state.sources[0].stopped, true)
})

test('background apps and failed audio downloads remain silent and usable', async () => {
  const app = fixture()
  app.player.setEnabled(true)
  app.state.visible = false
  assert.equal(await app.player.unlock(), false)
  assert.equal(app.state.contexts, 0)
  app.state.visible = true
  await app.player.unlock()
  app.state.visible = false
  assert.equal(await app.player.play('tap'), false)

  const broken = fixture({ broken: true })
  broken.player.setEnabled(true)
  await broken.player.unlock()
  assert.equal(await broken.player.play('tap'), false)
  assert.equal(broken.state.sources.length, 0)
})

// A status-zero response is valid only for files bundled in the native app.
test('Capacitor bundled audio accepts local status zero without accepting failed web requests', async () => {
  const native = fixture({ status: 0, local: true })
  native.player.setEnabled(true)
  await native.player.unlock()
  assert.equal(await native.player.play('tap'), true)
  const web = fixture({ status: 0 })
  web.player.setEnabled(true)
  await web.player.unlock()
  assert.equal(await web.player.play('tap'), false)
})
