export const REPLAY_START_SWINGS = 4
const MAX_REFILL_SWINGS = 8
export const EMPTY_REPLAY = {
  mode: 'locked', ready: false, wantsPlay: false, position: 0, duration: 0, count: 0,
  buffered: 0, bufferTarget: REPLAY_START_SWINGS,
}
// Browsers round media timestamps. Re-seeking to an unrepresentable floating
// point time every animation frame can prevent the decoder from ever settling.
const TIME_EPSILON = 0.002

// A playlist of completed swing windows. The visible canvas is only painted
// inside these windows; the source video never exposes unprocessed playback.
export function createAnalyzedPlayback(video, { onState = () => {}, onSwing = () => {} } = {}) {
  let windows = []
  let complete = false
  let analyzing = false
  let started = false
  let autoStart = true
  let wantsPlay = false
  let buffering = false
  let disposed = false
  let generation = 0
  let selected = -1
  let refillTarget = REPLAY_START_SWINGS
  let lastState = null
  let lastEmit = 0
  const ready = () => windows.length > 0 && (started || complete || windows.length >= REPLAY_START_SWINGS)
  const remaining = () => windows.filter((item) => item.end > video.currentTime + 0.001)
  const duration = () => windows.reduce((sum, item) => sum + item.end - item.start, 0)

  function emit(force = false) {
    if (disposed) return
    let position = 0
    for (const item of windows) {
      position += Math.max(0, Math.min(item.end - item.start, video.currentTime - item.start))
    }
    const mode = !ready() ? (analyzing ? 'preparing' : 'locked')
      : buffering ? 'buffering' : wantsPlay ? 'playing'
        : video.currentTime >= windows.at(-1).end ? 'ended' : 'paused'
    const state = { mode, ready: ready(), wantsPlay, position, duration: duration(), count: windows.length,
      buffered: started ? remaining().length : windows.length,
      bufferTarget: started ? refillTarget : REPLAY_START_SWINGS }
    const now = performance.now()
    if (force || !lastState || mode !== lastState.mode || state.count !== lastState.count || now - lastEmit >= 100) {
      lastState = state
      lastEmit = now
      onState(state)
    }
  }

  function select(index) {
    if (index !== selected) {
      selected = index
      onSwing(windows[index].swingIndex)
    }
  }

  function startVideo() {
    if (!wantsPlay || buffering || disposed || !ready()) return
    const token = generation
    Promise.resolve(video.play()).catch(() => {
      if (disposed || token !== generation) return
      wantsPlay = false
      buffering = false
      emit(true)
    })
  }

  function hold() {
    buffering = !complete
    if (complete) wantsPlay = false
    video.pause()
    const end = windows.at(-1)?.end
    if (end !== undefined && Math.abs(video.currentTime - end) > TIME_EPSILON) video.currentTime = end
    emit(true)
  }

  function tick() {
    if (disposed || !wantsPlay) return
    if (!ready()) { video.pause(); return }
    const time = video.currentTime
    const index = windows.findIndex((item) => time < item.end - 0.001)
    if (index === -1) { hold(); return }
    const window = windows[index]
    select(index)
    if (time < window.start - TIME_EPSILON) video.currentTime = window.start
    emit()
  }

  function play() {
    if (!ready() || disposed) return
    started = true
    autoStart = false
    wantsPlay = true
    buffering = false
    if (video.currentTime >= windows.at(-1).end - 0.001) video.currentTime = windows[0].start
    tick()
    startVideo()
    emit(true)
  }

  function pause() {
    generation++
    autoStart = false
    wantsPlay = false
    buffering = false
    video.pause()
    emit(true)
  }

  function update(swings, options = {}) {
    if (disposed) return
    analyzing = Boolean(options.analyzing)
    complete = Boolean(options.complete)
    windows = swings.flatMap((swing, swingIndex) => {
      const frames = swing.frames
      if (!frames?.length || !frames.some((frame) => frame.landmarks && frame.worldLandmarks)) return []
      const start = frames[0].time
      const end = frames.at(-1).time
      return Number.isFinite(start) && Number.isFinite(end) && end > start ? [{ start, end, swingIndex }] : []
    })
    if (!started && autoStart && ready()) {
      video.currentTime = windows[0].start
      play()
    } else if (buffering && wantsPlay) {
      // A user pause clears wantsPlay, so later results cannot restart it.
      const next = windows.findIndex((item) => item.end > video.currentTime + 0.001)
      if (next !== -1 && (complete || remaining().length >= refillTarget)) {
        buffering = false
        // Repeated underruns indicate analysis is slower than replay. Build a
        // larger cushion next time instead of stopping after every new swing.
        refillTarget = Math.min(MAX_REFILL_SWINGS, refillTarget + 2)
        video.currentTime = Math.max(video.currentTime, windows[next].start)
        tick()
        startVideo()
      } else if (complete) hold()
    } else if (!started && windows.length && !ready()) {
      // Show the first annotated frame while building the initial buffer.
      video.currentTime = windows[0].start
      select(0)
    }
    emit(true)
  }

  function seek(seconds, shouldPause = false) {
    if (!ready()) return
    if (shouldPause) pause()
    let remaining = Math.max(0, Math.min(duration(), seconds))
    for (let i = 0; i < windows.length; i++) {
      const item = windows[i]
      const length = item.end - item.start
      if (remaining < length || i === windows.length - 1) {
        video.currentTime = item.start + Math.min(remaining, length)
        buffering = false
        select(i)
        tick()
        if (wantsPlay && !buffering && video.paused) startVideo()
        emit(true)
        return
      }
      remaining -= length
    }
  }

  function seekSource(time) {
    if (!ready()) return
    let before = 0
    for (const item of windows) {
      if (time <= item.end) {
        seek(before + Math.max(0, time - item.start), true)
        return
      }
      before += item.end - item.start
    }
    seek(duration(), true)
  }

  function reset() {
    generation++
    windows = []
    complete = false
    analyzing = false
    started = false
    autoStart = true
    wantsPlay = false
    buffering = false
    selected = -1
    refillTarget = REPLAY_START_SWINGS
    video.pause()
    emit(true)
  }

  const onPlay = () => {
    if (!wantsPlay || !ready()) video.pause()
    else tick()
  }
  const onPause = () => {
    // A queued pause event can arrive after a buffer has already resumed.
    if (!video.paused) return
    if (wantsPlay && !buffering && !video.ended) {
      wantsPlay = false
      autoStart = false
    }
    emit()
  }
  video.addEventListener('play', onPlay)
  video.addEventListener('pause', onPause)
  video.addEventListener('timeupdate', tick)
  video.addEventListener('seeking', tick)
  video.addEventListener('ended', tick)
  emit(true)
  return {
    update, tick, reset, pause, seek, seekSource,
    toggle: () => wantsPlay ? pause() : play(),
    dispose() {
      disposed = true
      generation++
      wantsPlay = false
      video.pause()
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('timeupdate', tick)
      video.removeEventListener('seeking', tick)
      video.removeEventListener('ended', tick)
    },
  }
}
