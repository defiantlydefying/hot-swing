import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelPressFeedback, feedbackControl, pressFeedback } from './interactions'
import { readPreferences, writePreferences } from './preferences'
import { createSoundPlayer } from './sounds'
import { FeedbackContext, useFeedback } from './feedbackContext'

export function FeedbackProvider({ children }) {
  const [preferences, setPreferences] = useState(readPreferences)
  const current = useRef(preferences)
  const preview = useRef(0)
  const [saved, setSaved] = useState(true)
  const [soundError, setSoundError] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [player] = useState(() => createSoundPlayer())

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => {
      setReducedMotion(query.matches)
      if (query.matches) cancelPressFeedback()
    }
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    const hide = () => { if (document.visibilityState !== 'visible') player.setEnabled(false) }
    document.addEventListener('visibilitychange', hide)
    return () => { document.removeEventListener('visibilitychange', hide); player.setEnabled(false) }
  }, [player])

  const prepareSound = useCallback(() => {
    player.setEnabled(current.current.sound)
    if (current.current.sound) void player.unlock()
  }, [player])

  const setPreference = useCallback((key, value) => {
    if (!['animations', 'sound'].includes(key)) return
    const next = { ...current.current, [key]: value === true }
    current.current = next
    setPreferences(next)
    setSaved(writePreferences(next))
    if (key === 'animations' && !value) cancelPressFeedback()
    if (key === 'sound') {
      const request = ++preview.current
      player.setEnabled(next.sound)
      setSoundError(false)
      if (next.sound) {
        void player.unlock().then((ready) => ready && player.play('tap', { maxDelay: 1200 }))
          .then((played) => { if (request === preview.current && current.current.sound) setSoundError(!played) })
      }
    }
  }, [player])

  const playSound = useCallback((kind) => player.play(kind), [player])
  const onControlClick = useCallback((event) => {
    const control = feedbackControl(event.target)
    if (!control) return
    if (current.current.animations) pressFeedback(event)
    if (control.dataset.sound === 'none' || !current.current.sound) return
    // Pressing the selected destination should not announce another change.
    if (control.matches('.tab[aria-current="page"]')) return
    const kind = control.dataset.sound === 'confirm' || control.getAttribute('aria-pressed') === 'false' ? 'confirm' : 'tap'
    player.setEnabled(true)
    void player.unlock().then((ready) => ready && player.play(kind))
  }, [player])

  return <FeedbackContext.Provider value={{ preferences, saved, soundError, reducedMotion, setPreference, prepareSound, onControlClick, playSound }}>{children}</FeedbackContext.Provider>
}

export function ProfileSettings() {
  const { preferences, saved, soundError, reducedMotion, setPreference } = useFeedback()
  return <section className="profile-settings" aria-labelledby="app-settings-title">
    <h2 className="section-label mono" id="app-settings-title">Settings</h2>
    <div className="card settings-card">
      <div className="settings-row">
        <div><strong id="animations-label">Animations</strong><p id="animations-description">Button feedback and screen transitions.</p></div>
        <button type="button" role="switch" aria-checked={preferences.animations} aria-labelledby="animations-label" aria-describedby="animations-description" className="settings-switch" onClick={() => setPreference('animations', !preferences.animations)}><span aria-hidden="true" /></button>
      </div>
      <div className="settings-row">
        <div><strong id="sound-label">Sound effects</strong><p id="sound-description">Quiet taps and completion cues.</p></div>
        <button type="button" role="switch" aria-checked={preferences.sound} aria-labelledby="sound-label" aria-describedby="sound-description" className="settings-switch" data-sound="none" onClick={() => setPreference('sound', !preferences.sound)}><span aria-hidden="true" /></button>
      </div>
    </div>
    {reducedMotion && preferences.animations && <p className="settings-note">Your device’s Reduce Motion setting is on, so interface animations are reduced.</p>}
    {soundError && <p className="settings-note" role="status">Sound couldn’t start. Turn sound off and on to try again.</p>}
    {!saved && <p className="settings-note" role="status">These settings couldn’t be saved. They’ll apply until you close or refresh the app.</p>}
  </section>
}
