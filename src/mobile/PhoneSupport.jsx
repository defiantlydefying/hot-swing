import { createContext, useContext, useEffect, useState } from 'react'
import { isNative } from './platform'

const PhoneContext = createContext(null)

export function PhoneSupport({ children }) {
  const [prompt, setPrompt] = useState(null)
  const [installed, setInstalled] = useState(() => isNative() || window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true)
  const [waiting, setWaiting] = useState(null)
  useEffect(() => {
    const offer = (event) => { event.preventDefault(); setPrompt(event) }
    const done = () => { setInstalled(true); setPrompt(null) }
    window.addEventListener('beforeinstallprompt', offer)
    window.addEventListener('appinstalled', done)
    return () => {
      window.removeEventListener('beforeinstallprompt', offer)
      window.removeEventListener('appinstalled', done)
    }
  }, [])
  useEffect(() => {
    if (!import.meta.env.PROD || isNative() || !('serviceWorker' in navigator)) return
    let live = true
    navigator.serviceWorker.register('/sw.js').then((registration) => {
      if (!live) return
      if (registration.waiting) setWaiting(registration.waiting)
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing
        worker?.addEventListener('statechange', () => {
          if (live && worker.state === 'installed' && navigator.serviceWorker.controller) setWaiting(worker)
        })
      })
    }).catch((error) => console.warn('App cache could not be prepared', error))
    return () => { live = false }
  }, [])
  async function install() {
    if (!prompt) return
    await prompt.prompt()
    const choice = await prompt.userChoice
    setPrompt(null)
    if (choice.outcome === 'accepted') setInstalled(true)
  }
  function update() {
    if (!waiting) return
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
    waiting.postMessage({ type: 'SKIP_WAITING' })
  }
  return <PhoneContext.Provider value={{ installed, canInstall: Boolean(prompt), install, update, updateAvailable: Boolean(waiting) }}>{children}</PhoneContext.Provider>
}

export function PhoneInstall() {
  const phone = useContext(PhoneContext)
  if (!phone || isNative()) return null
  return <section className="card phone-install">
    <h2>Hot Swing on your phone</h2>
    <p className="muted small">{phone.installed ? 'Installed on this device. Your saved sessions stay here.' : 'Add Hot Swing to your home screen to open it like an app.'}</p>
    {phone.canInstall && !phone.installed && <button type="button" onClick={phone.install}>Install Hot Swing</button>}
    {!phone.installed && <details><summary>How to install</summary><p className="small">On iPhone, open Hot Swing in Safari, tap Share, then Add to Home Screen. On Android, open the browser menu and choose Install app or Add to Home screen. Installation options depend on your browser.</p></details>}
    {phone.updateAvailable && <div><p className="small">An update is ready. Finish your current analysis before reloading.</p><button type="button" className="secondary" onClick={phone.update}>Update and reload</button></div>}
  </section>
}
