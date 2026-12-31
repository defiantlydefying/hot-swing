import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAnalyzedPlayback } from '../src/components/analyzedPlayback.js'

class Video extends EventTarget {
  paused = true
  ended = false
  time = 0
  plays = 0
  rejectPlay = false
  precision = 0
  seeks = 0
  get currentTime() { return this.time }
  set currentTime(value) {
    this.seeks++
    if (this.precision) value = Math.floor(value * this.precision) / this.precision
    if (this.time === value) return
    this.time = value
    this.dispatchEvent(new Event('seeking'))
  }
  play() {
    this.plays++
    if (this.rejectPlay) return Promise.reject(new Error('Autoplay denied'))
    this.paused = false
    this.dispatchEvent(new Event('play'))
    return Promise.resolve()
  }
  pause() {
    if (this.paused) return
    this.paused = true
    this.dispatchEvent(new Event('pause'))
  }
  advance(time) { this.time = time; this.dispatchEvent(new Event('timeupdate')) }
}

const swing = (start, end) => ({ frames: [
  { time: start, landmarks: [{}], worldLandmarks: [{}] },
  { time: end, landmarks: [{}], worldLandmarks: [{}] },
] })
const first = swing(1, 2)
const second = swing(4, 5)
const third = swing(8, 9)
const fourth = swing(12, 13)
const fifth = swing(16, 17)
const initialFour = [first, second, third, fourth]
const nextFour = [fifth, swing(20, 21), swing(24, 25), swing(28, 29)]

function setup() {
  const video = new Video()
  let state
  const selected = []
  const player = createAnalyzedPlayback(video, { onState: (next) => { state = next }, onSwing: (index) => selected.push(index) })
  return { video, player, selected, get state() { return state } }
}

test('raw playback is blocked before analysis and while the initial buffer fills', async () => {
  const app = setup()
  await app.video.play()
  assert.equal(app.video.paused, true)
  app.player.update([first], { analyzing: true })
  assert.equal(app.state.mode, 'preparing')
  assert.equal(app.state.ready, false)
  app.player.toggle()
  assert.equal(app.video.paused, true)
})

test('the fourth completed swing starts playback without waiting for the rest', () => {
  const app = setup()
  for (let count = 1; count < 4; count++) {
    app.player.update(initialFour.slice(0, count), { analyzing: true })
    assert.equal(app.video.paused, true)
    assert.equal(app.state.ready, false)
  }
  app.player.update(initialFour, { analyzing: true })
  assert.equal(app.video.paused, false)
  assert.equal(app.video.currentTime, 1)
  assert.equal(app.state.mode, 'playing')
  assert.equal(app.state.count, 4)
})

test('one-swing clips start automatically when analysis finishes', () => {
  const app = setup()
  app.player.update([first], { analyzing: true })
  app.player.update([first], { complete: true })
  assert.equal(app.video.paused, false)
  assert.equal(app.state.ready, true)
})

test('a clip with fewer than four swings starts once all of them are analyzed', () => {
  const app = setup()
  app.player.update([first], { analyzing: true, total: 3 })
  app.player.update([first, second], { analyzing: true, total: 3 })
  assert.equal(app.state.ready, false)
  assert.equal(app.state.bufferTarget, 3)
  app.player.update([first, second, third], { analyzing: true, total: 3 })
  assert.equal(app.video.paused, false)
  assert.equal(app.state.mode, 'playing')
})

test('a duel replay starts after the task’s strokes even when the clip has more swings', () => {
  const app = setup()
  app.player.update([first, second], { analyzing: true, total: 9, startAfter: 3 })
  assert.equal(app.state.ready, false)
  app.player.update([first, second, third], { analyzing: true, total: 9, startAfter: 3 })
  assert.equal(app.state.mode, 'playing')
})

test('near the end of a clip a refill waits only for the swings that are left', () => {
  const app = setup()
  const six = [...initialFour, fifth, swing(20, 21)]
  app.player.update(initialFour, { analyzing: true, total: 6 })
  app.video.advance(13)
  assert.equal(app.state.mode, 'buffering')
  assert.equal(app.state.bufferTarget, 2)
  app.player.update(six.slice(0, 5), { analyzing: true, total: 6 })
  assert.equal(app.state.mode, 'buffering')
  app.player.update(six, { analyzing: true, total: 6 })
  assert.equal(app.state.mode, 'playing')
  assert.equal(app.video.paused, false)
})

test('idle gaps play in real time and playback stops at the analyzed frontier', () => {
  const app = setup()
  app.player.update(initialFour, { analyzing: true })
  app.video.advance(2.5)
  assert.equal(app.video.currentTime, 2.5)
  assert.equal(app.video.paused, false)
  assert.equal(app.selected.at(-1), 0)
  app.video.advance(4.5)
  assert.equal(app.selected.at(-1), 1)
  app.video.advance(13.2)
  assert.equal(app.video.currentTime, 13)
  assert.equal(app.video.paused, true)
  assert.equal(app.state.mode, 'buffering')
  assert.equal(app.state.wantsPlay, true)
})

test('refill waits for four new swings instead of resuming after just one', () => {
  const app = setup()
  app.player.update(initialFour, { analyzing: true })
  app.video.advance(13)
  app.player.update([...initialFour, fifth], { analyzing: true })
  assert.equal(app.video.paused, true)
  assert.equal(app.state.mode, 'buffering')
  assert.equal(app.state.buffered, 1)
  app.player.update([...initialFour, ...nextFour], { analyzing: true })
  // Resumes where it stopped; the gap before the next swing plays normally.
  assert.equal(app.video.currentTime, 13)
  assert.equal(app.video.paused, false)
  assert.equal(app.state.mode, 'playing')
})

test('user pause is respected when more analysis results arrive', () => {
  const app = setup()
  app.player.update(initialFour, { analyzing: true })
  app.video.advance(13)
  app.player.pause()
  app.player.update([...initialFour, ...nextFour], { complete: true })
  assert.equal(app.video.paused, true)
  assert.equal(app.state.wantsPlay, false)
})

test('the completed replay ends at the last annotated frame and can restart', () => {
  const app = setup()
  app.player.update([first, second], { complete: true })
  app.video.advance(6)
  assert.equal(app.video.currentTime, 5)
  assert.equal(app.state.mode, 'ended')
  app.player.update([first, second], { complete: true })
  assert.equal(app.video.paused, true)
  app.player.toggle()
  assert.equal(app.video.currentTime, 1)
  assert.equal(app.video.paused, false)
})

test('the replay scrubber follows the real timeline and clamps future seeks', () => {
  const app = setup()
  app.player.update([first, second], { complete: true })
  app.player.seek(1.5, true)
  assert.equal(app.video.currentTime, 2.5)
  assert.equal(app.video.paused, true)
  app.player.seek(100, true)
  assert.equal(app.video.currentTime, 5)
  app.player.seekSource(3)
  assert.equal(app.video.currentTime, 3)
})

test('seeking during analysis cannot pass the last finished swing', () => {
  const app = setup()
  app.player.update(initialFour, { analyzing: true, range: { start: 0, end: 30 } })
  assert.equal(app.state.duration, 30)
  assert.equal(app.state.playable, 13)
  app.player.seek(20, true)
  assert.equal(app.video.currentTime, 13)
})

test('a finished analysis plays the whole range, including the gaps around swings', () => {
  const app = setup()
  app.player.update([first, second], { complete: true, range: { start: 0, end: 10 } })
  assert.equal(app.video.currentTime, 0)
  assert.equal(app.video.paused, false)
  app.video.advance(7)
  assert.equal(app.video.paused, false)
  assert.equal(app.state.mode, 'playing')
  app.video.advance(10.4)
  assert.equal(app.video.currentTime, 10)
  assert.equal(app.state.mode, 'ended')
})

test('seeking backward out of buffering resumes a requested replay', () => {
  const app = setup()
  app.player.update(initialFour, { analyzing: true })
  app.video.advance(13)
  app.player.seek(0.5)
  assert.equal(app.video.currentTime, 1.5)
  assert.equal(app.video.paused, false)
})

test('reset locks playback and clears the previous clip queue', () => {
  const app = setup()
  app.player.update(initialFour, { analyzing: true })
  app.player.reset()
  assert.equal(app.video.paused, true)
  assert.equal(app.state.count, 0)
  assert.equal(app.state.ready, false)
  app.player.update([third], { analyzing: true })
  assert.equal(app.video.paused, true)
})

test('autoplay rejection leaves an unlocked replay that can be started manually', async () => {
  const app = setup()
  app.video.rejectPlay = true
  app.player.update(initialFour, { analyzing: true })
  await Promise.resolve()
  assert.equal(app.state.ready, true)
  assert.equal(app.state.wantsPlay, false)
  app.video.rejectPlay = false
  app.player.toggle()
  assert.equal(app.video.paused, false)
})

test('empty or untracked windows never unlock the player', () => {
  const app = setup()
  app.player.update([{ frames: [] }, { frames: [{ time: 1 }, { time: 2 }] }], { complete: true })
  assert.equal(app.state.ready, false)
  assert.equal(app.video.paused, true)
})

test('rounded browser timestamps do not cause endless seeks at swing boundaries', () => {
  const app = setup()
  app.video.precision = 1e6
  app.player.update([swing(1 + 0.5 / 30, 2 - 0.5 / 30), swing(3 + 0.5 / 30, 4 - 0.5 / 30), swing(6, 7), swing(9, 10 - 0.5 / 30)], { analyzing: true })
  app.video.advance(2)
  const seeks = app.video.seeks
  for (let i = 0; i < 100; i++) app.player.tick()
  assert.equal(app.video.seeks, seeks)
  app.video.advance(10)
  const heldSeeks = app.video.seeks
  for (let i = 0; i < 100; i++) app.player.tick()
  assert.equal(app.video.seeks, heldSeeks)
  assert.equal(app.state.mode, 'buffering')
})


test('a completed analysis releases a partial refill instead of waiting forever', () => {
  const app = setup()
  app.player.update(initialFour, { analyzing: true })
  app.video.advance(13)
  app.player.update([...initialFour, fifth], { analyzing: true })
  assert.equal(app.video.paused, true)
  app.player.update([...initialFour, fifth], { complete: true })
  assert.equal(app.video.currentTime, 13)
  assert.equal(app.video.paused, false)
})

test('repeated stalls increase the refill cushion, capped at eight swings', () => {
  const app = setup()
  let queue = [...initialFour]
  app.player.update(queue, { analyzing: true })
  app.video.advance(13)
  queue.push(...nextFour)
  app.player.update(queue, { analyzing: true })
  assert.equal(app.state.bufferTarget, 6)
  app.video.advance(29)
  const six = Array.from({ length: 6 }, (_, i) => swing(32 + i * 4, 33 + i * 4))
  app.player.update([...queue, ...six.slice(0, 5)], { analyzing: true })
  assert.equal(app.video.paused, true)
  queue.push(...six)
  app.player.update(queue, { analyzing: true })
  assert.equal(app.video.paused, false)
  assert.equal(app.state.bufferTarget, 8)
  app.video.advance(53)
  const eight = Array.from({ length: 8 }, (_, i) => swing(56 + i * 4, 57 + i * 4))
  app.player.update([...queue, ...eight], { analyzing: true })
  assert.equal(app.state.bufferTarget, 8)
})

test('two- and three-swing clips start when analysis finishes', () => {
  for (const count of [2, 3]) {
    const app = setup()
    const clips = initialFour.slice(0, count)
    app.player.update(clips, { analyzing: true })
    assert.equal(app.video.paused, true)
    app.player.update(clips, { complete: true })
    assert.equal(app.video.paused, false)
  }
})

test('hidden analysis can finish without starting invisible playback', () => {
  const app = setup()
  app.player.update(initialFour, { complete: true, active: false })
  assert.equal(app.video.plays, 0)
  assert.equal(app.video.paused, true)
  assert.equal(app.state.ready, true)
  app.player.update(initialFour, { complete: true, active: true })
  assert.equal(app.video.plays, 1)
})

test('leaving Analyze pauses playback and returning preserves its position', () => {
  const app = setup()
  app.player.update(initialFour, { analyzing: true })
  app.video.advance(4.5)
  app.player.update(initialFour, { analyzing: true, active: false })
  assert.equal(app.video.paused, true)
  const plays = app.video.plays
  app.player.update([...initialFour, fifth], { complete: true, active: false })
  app.player.update([...initialFour, fifth], { complete: true, active: true })
  assert.equal(app.video.plays, plays)
  assert.equal(app.video.currentTime, 4.5)
  app.player.toggle()
  assert.equal(app.video.currentTime, 4.5)
  assert.equal(app.video.paused, false)
})
