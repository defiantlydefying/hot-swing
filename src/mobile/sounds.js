const FILES = { tap: '/sounds/soft-tap.mp3', confirm: '/sounds/soft-confirm.mp3', ready: '/sounds/soft-ready.mp3' }
const LEVELS = { tap: 0.11, confirm: 0.12, ready: 0.13 }

// Audio is created/resumed only from a user gesture. No autoplay on launch,
// no delayed backlog of clicks, and disabling sound stops active cues too.
export function createSoundPlayer({
  createContext = () => {
    const Audio = window.AudioContext ?? window.webkitAudioContext
    return Audio ? new Audio() : null
  },
  fetchAudio = (url) => fetch(url),
  now = () => performance.now(),
  visible = () => document.visibilityState === 'visible',
  localAssets = () => window.location.protocol === 'capacitor:' && window.location.hostname === 'localhost',
} = {}) {
  let context = null
  let enabled = false
  let epoch = 0
  let lastStarted = -Infinity
  const buffers = new Map()
  const active = new Map()

  function release(source, gain) {
    // A brief fade prevents a cut-off click when tapping quickly or muting.
    const at = context.currentTime
    gain.gain.cancelScheduledValues(at)
    gain.gain.setValueAtTime(gain.gain.value, at)
    gain.gain.linearRampToValueAtTime(0, at + 0.018)
    try { source.stop(at + 0.02) } catch { /* Already ended. */ }
  }

  function load(kind) {
    if (!buffers.has(kind)) {
      const request = fetchAudio(FILES[kind]).then((result) => {
        // WKWebView reports status 0 for bundled files on Capacitor’s local scheme.
        // Still decode the body below, so missing/invalid files fail safely.
        if (!result.ok && !(result.status === 0 && localAssets())) throw Error('Sound unavailable')
        return result.arrayBuffer()
      }).then((bytes) => context.decodeAudioData(bytes)).catch((error) => {
        buffers.delete(kind)
        throw error
      })
      buffers.set(kind, request)
    }
    return buffers.get(kind)
  }

  function setEnabled(value) {
    enabled = value === true
    if (!enabled) {
      epoch++
      for (const [source, gain] of active) release(source, gain)
      active.clear()
    }
  }

  async function unlock() {
    if (!enabled || !visible()) return false
    const version = epoch
    try {
      if (!context || context.state === 'closed') {
        context = createContext()
        buffers.clear()
      }
      if (!context) return false
      // Start resume synchronously in the originating click/pointer event.
      const resumed = context.state === 'running' ? Promise.resolve() : context.resume()
      for (const kind of Object.keys(FILES)) void load(kind).catch(() => {})
      await resumed
      return enabled && version === epoch && context.state === 'running'
    } catch {
      return false
    }
  }

  async function play(kind = 'tap', { maxDelay = 250 } = {}) {
    if (!enabled || !context || !FILES[kind] || !visible()) return false
    const version = epoch
    const requested = now()
    try {
      const buffer = await load(kind)
      if (!enabled || version !== epoch || !visible() || context.state !== 'running') return false
      if (now() - requested > maxDelay || now() - lastStarted < 65) return false
      // Keep fast taps quiet rather than layering overlapping sounds.
      for (const [previous, gain] of active) release(previous, gain)
      active.clear()
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = buffer
      source.connect(gain)
      gain.connect(context.destination)
      const start = context.currentTime
      const duration = buffer.duration
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(LEVELS[kind], start + Math.min(0.009, duration / 4))
      gain.gain.setValueAtTime(LEVELS[kind], start + Math.max(duration - 0.06, duration / 2))
      gain.gain.linearRampToValueAtTime(0, start + duration)
      source.onended = () => { active.delete(source); source.disconnect(); gain.disconnect() }
      active.set(source, gain)
      source.start()
      lastStarted = now()
      return true
    } catch {
      return false
    }
  }
  return { setEnabled, unlock, play }
}
