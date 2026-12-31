export const REPLAY_START_SWINGS = 4
const MAX_REFILL_SWINGS = 8
export const EMPTY_REPLAY = {
  mode: 'locked', ready: false, wantsPlay: false, position: 0, duration: 0, playable: 0, count: 0,
  buffered: 0, bufferTarget: REPLAY_START_SWINGS,
}
// Browsers round media timestamps. Re-seeking to an unrepresentable floating
// point time every animation frame can prevent the decoder from ever settling.
const TIME_EPSILON = 0.002

// Plays the analyzed clip in real time, idle moments between swings
// included, which gives analysis more time to stay ahead of the replay.
// Playback stops at the frontier: the end of the last finished swing, since
// the gap after it may still hold a swing being analyzed. Once analysis is
// complete, it plays to the end of the analyzed range.
export function createAnalyzedPlayback(video, { onState = () => {}, onSwing = () => {} } = {}) {
  let windows = []
  // The analyzed range of the clip, { start, end } in seconds, if known.
  let timeline = null
  let complete = false
  let analyzing = false
  let started = false
  let autoStart = true
  let wantsPlay = false
  let buffering = false
  let disposed = false
  let active = true
  let generation = 0
  let selected = -1
  let refillTarget = REPLAY_START_SWINGS
  // How many swings the clip has, once analysis knows, and the most the
  // replay should wait for before it starts (a duel's task length).
  let total = Infinity
  let startCap = Infinity
  let lastState = null
  let lastEmit = 0
  // A clip with fewer swings than usual starts once all of them are ready.
  const startTarget = () => Math.max(1, Math.min(REPLAY_START_SWINGS, total, startCap))
  const ready = () => windows.length > 0 && (started || complete || windows.length >= startTarget())
  // Swings still to come from analysis.
  const left = () => (complete ? 0 : Math.max(0, total - windows.length))
  // Near the end of a clip fewer swings are left than a refill waits for.
  const refillGoal = () => Math.max(1, Math.min(refillTarget, remaining().length + left()))
  const remaining = () => windows.filter((item) => item.end > video.currentTime + 0.001)
  const first = () => timeline?.start ?? windows[0]?.start ?? 0
  // How far the replay may play right now.
  const frontier = () =>
    complete ? Math.max(timeline?.end ?? 0, windows.at(-1)?.end ?? first()) : (windows.at(-1)?.end ?? first())
  const duration = () => Math.max(timeline?.end ?? 0, frontier()) - first()

  function emit(force = false) {
    if (disposed) return
    const position = Math.max(0, Math.min(video.currentTime, frontier()) - first())
    const mode = !ready() ? (analyzing ? 'preparing' : 'locked')
      : buffering ? 'buffering' : wantsPlay ? 'playing'
        : complete && video.currentTime >= frontier() - 0.001 ? 'ended' : 'paused'
    const state = { mode, ready: ready(), wantsPlay, position, duration: duration(),
      playable: frontier() - first(), count: windows.length,
      buffered: started ? remaining().length : windows.length,
      bufferTarget: started ? refillGoal() : startTarget() }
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
    if (!active || !wantsPlay || buffering || disposed || !ready()) return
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
    const end = frontier()
    if (Math.abs(video.currentTime - end) > TIME_EPSILON) video.currentTime = end
    emit(true)
  }

  function tick() {
    if (disposed || !wantsPlay) return
    if (!ready()) { video.pause(); return }
    const time = video.currentTime
    if (time >= frontier() - 0.001) { hold(); return }
    // Between swings nothing is selected anew; the last swing stays chosen.
    const index = windows.findIndex((item) => time >= item.start - TIME_EPSILON && time < item.end - 0.001)
    if (index !== -1) select(index)
    emit()
  }

  function play() {
    if (!ready() || disposed) return
    started = true
    autoStart = false
    wantsPlay = true
    buffering = false
    if (video.currentTime >= frontier() - 0.001) video.currentTime = first()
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
    const wasActive = active
    active = options.active !== false
    if (!active && wasActive) {
      if (started) pause()
      else video.pause()
    }
    analyzing = Boolean(options.analyzing)
    complete = Boolean(options.complete)
    total = options.total > 0 ? options.total : Infinity
    startCap = options.startAfter > 0 ? options.startAfter : Infinity
    const range = options.range
    timeline = range && Number.isFinite(range.start) && Number.isFinite(range.end) && range.end > range.start
      ? { start: range.start, end: range.end } : null
    windows = swings.flatMap((swing, swingIndex) => {
      const frames = swing.frames
      if (!frames?.length || !frames.some((frame) => frame.landmarks && frame.worldLandmarks)) return []
      const start = frames[0].time
      const end = frames.at(-1).time
      return Number.isFinite(start) && Number.isFinite(end) && end > start ? [{ start, end, swingIndex }] : []
    })
    if (active && !started && autoStart && ready()) {
      video.currentTime = first()
      play()
    } else if (buffering && wantsPlay) {
      // A user pause clears wantsPlay, so later results cannot restart it.
      if (frontier() > video.currentTime + 0.001 && (complete || remaining().length >= refillGoal())) {
        buffering = false
        // Repeated underruns indicate analysis is slower than replay. Build a
        // larger cushion next time instead of stopping after every new swing.
        refillTarget = Math.min(MAX_REFILL_SWINGS, refillTarget + 2)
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

  // Seek to a position on the replay timeline, in seconds from its start.
  // Positions past the frontier are not analyzed yet, so they clamp to it.
  function seek(seconds, shouldPause = false) {
    if (!ready()) return
    if (shouldPause) pause()
    const time = first() + Math.max(0, Math.min(frontier() - first(), seconds))
    video.currentTime = time
    buffering = false
    const index = windows.findIndex((item) => time >= item.start - TIME_EPSILON && time <= item.end)
    if (index !== -1) select(index)
    tick()
    if (wantsPlay && !buffering && video.paused) startVideo()
    emit(true)
  }

  // Seek to a time in the source video.
  function seekSource(time) {
    if (!ready()) return
    seek(time - first(), true)
  }

  function reset() {
    generation++
    windows = []
    timeline = null
    complete = false
    analyzing = false
    started = false
    autoStart = true
    wantsPlay = false
    buffering = false
    selected = -1
    refillTarget = REPLAY_START_SWINGS
    total = Infinity
    startCap = Infinity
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
