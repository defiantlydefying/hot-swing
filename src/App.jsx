import Landing from './Landing'
import AppShell from './social/AppShell'
import { SocialProvider } from './social/store'
import { useRoute } from './router'

export default function App() {
  const route = useRoute()
  // The social state lives above both areas, so it survives switching between them.
  return (
    <SocialProvider>
      {route.area === 'app' ? <AppShell page={route.page} id={route.id} /> : <Landing />}
    </SocialProvider>
  )
}
