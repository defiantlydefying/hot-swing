import { lazy, Suspense } from 'react'
import Landing from './Landing'
import { SocialProvider } from './social/store'
import { useRoute } from './router'
import { PhoneSupport } from './mobile/PhoneSupport'
import { FeedbackProvider } from './mobile/FeedbackSettings'

const AppShell = lazy(() => import('./social/AppShell'))

export default function App() {
  const route = useRoute()
  // The social state lives above both areas, so it survives switching between them.
  return (
    <FeedbackProvider><PhoneSupport><SocialProvider>
      {route.area === 'app' ? <Suspense fallback={<p className="muted" role="status">Opening Hot Swing…</p>}><AppShell page={route.page} id={route.id} /></Suspense> : <Landing />}
    </SocialProvider></PhoneSupport></FeedbackProvider>
  )
}
