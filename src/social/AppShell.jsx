import { useEffect, useState } from 'react'
import { appLink } from '../router'
import { useSocial } from './store'
import { Avatar, Icon, TierBadge } from './ui'
import Feed from './pages/Feed'
import Duels from './pages/Duels'
import Ranks from './pages/Ranks'
import Profile from './pages/Profile'
import AnalyzePage from './pages/AnalyzePage'
import Play from './pages/Play'
import { useFeedback } from '../mobile/feedbackContext'
import './social.css'
import './mobile.css'
import './interactions.css'

const TABS = [
  { page: 'feed', label: 'Feed', icon: 'feed' },
  { page: 'duels', label: 'Duels', icon: 'duel' },
  { page: 'analyze', label: 'Analyze', icon: 'analyze', primary: true },
  { page: 'play', label: 'Play', icon: 'play' },
  { page: 'ranks', label: 'Ranks', icon: 'ranks' },
  { page: 'profile', label: 'Profile', icon: 'profile' },
]

function Toast() {
  const { toast, clearToast } = useSocial()
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(clearToast, 2600)
    return () => clearTimeout(timer)
  }, [toast, clearToast])
  return toast ? (
    <div className="toast mono" role="status">
      {toast}
    </div>
  ) : null
}

function Shell({ page, id }) {
  const { preferences, reducedMotion, prepareSound, onControlClick } = useFeedback()
  const { me, duels, storageAvailable, team } = useSocial()
  const yourMove = duels.filter((d) => d.status === 'yours').length
  const current = TABS.some((t) => t.page === page) ? page : 'analyze'
  const [analysisDuelId, setAnalysisDuelId] = useState(page === 'analyze' ? id : null)
  if (current === 'analyze' && analysisDuelId !== (id ?? null)) setAnalysisDuelId(id ?? null)

  let content
  if (current === 'duels') content = <Duels key={id ?? 'all'} id={id} />
  else if (current === 'ranks') content = <Ranks />
  else if (current === 'play') content = <Play />
  else if (current === 'profile') content = <Profile id={id} />
  else if (current === 'analyze') content = null
  else content = <Feed />

  return (
    <div className="app" data-animations={preferences.animations && !reducedMotion ? 'on' : 'off'} onPointerDownCapture={prepareSound} onKeyDownCapture={(event) => { if (event.key === 'Enter' || event.key === ' ') prepareSound() }} onClickCapture={onControlClick}>
      <aside className="sidebar">
        <a className="logo" href={appLink('analyze')}>
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="27" />
            <path d="M11 19c9 4 13 11 13 13s-4 9-13 13M53 19c-9 4-13 11-13 13s4 9 13 13" />
          </svg>
          hot<span>swing</span>
        </a>
        <nav className="tabs" aria-label="App">
          {TABS.map((tab) => (
            <a
              key={tab.page}
              href={appLink(tab.page)}
              className={`tab tab-${tab.page} ${current === tab.page ? 'active' : ''} ${tab.primary ? 'primary' : ''} ${tab.page === 'feed' && current === 'play' ? 'mobile-parent-active' : ''}`}
              aria-current={current === tab.page ? 'page' : undefined}
            >
              <Icon name={tab.icon} size={24} />
              <span>{tab.label}</span>
              {tab.page === 'duels' && yourMove > 0 && <span className="count">{yourMove}</span>}
            </a>
          ))}
        </nav>
        <a className="me-card" href={appLink('profile')}>
          <Avatar player={me} size={36} />
          <span>
            <strong>{me.name}</strong>
            <TierBadge elo={me.elo} />
          </span>
        </a>
        <p className="demo-note mono">Demo data · accounts coming soon</p>
        <a className="about-link muted small" href="#/about">About Hot Swing</a>
      </aside>
      <main className="app-main">
        <div className="mobile-appbar">
          <a href={appLink('analyze')} className="mobile-wordmark" aria-label="Hot Swing studio">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M5 6c5 2 5 10 0 12M19 6c-5 2-5 10 0 12" /></svg>
            hot swing
          </a>
          <span className="mobile-team">{team.name}</span>
        </div>
        {!storageAvailable && <p className="card small" role="status">Device storage is unavailable. Your changes will last until you close or refresh the app.</p>}
        {/* Keep the clip, model results and analysis job alive between tabs. */}
        <div hidden={current !== 'analyze'} className={current === 'analyze' ? 'page-transition' : undefined}>
          <AnalyzePage duelId={analysisDuelId} active={current === 'analyze'} />
        </div>
        <div className="page-transition" key={current}>{content}</div>
      </main>
      <Toast />
    </div>
  )
}

export default function AppShell({ page, id }) {
  return <Shell page={page} id={id} />
}
