import { appLink } from '../../router'
import { BADGES, ME } from '../demoData'
import { tierFor } from '../elo'
import { useSocial } from '../store'
import { Avatar, Icon, PoseThumb, TierBadge } from '../ui'
import { PhoneInstall } from '../../mobile/PhoneSupport'
import { ProfileSettings } from '../../mobile/FeedbackSettings'

function Badge({ badge, earned }) {
  return <div className={`badge ${earned ? 'earned' : ''}`}>
    <span className="badge-hex" aria-hidden="true"><Icon name={badge.icon} size={23} /></span>
    <div className="badge-copy">
      <strong>{badge.name}</strong>
      <span className="muted">{badge.text}</span>
    </div>
    {!earned && <span className="sr-only">Not yet earned</span>}
  </div>
}

export default function Profile({ id }) {
  const { player, posts, duels, nudge, nudged, sessions } = useSocial()
  const p = player(id ?? ME) ?? player(ME)
  const isMe = p.id === ME
  const tier = tierFor(p.elo)
  const swings = posts.filter((post) => post.type === 'swing' && post.playerId === p.id)
  const record = duels.filter((d) => d.status === 'done' && (d.challenger === p.id || d.opponent === p.id))
  const badges = Object.entries(BADGES)
  const earnedBadges = badges.filter(([key]) => p.badges.includes(key))
  const lockedBadges = badges.filter(([key]) => !p.badges.includes(key))
  return (
    <div className="page profile-page">
      <section className="card profile-head brackets">
        <div className="profile-identity">
          <Avatar player={p} size={72} ring />
          <div className="grow">
            <h1>{p.name}</h1>
            <TierBadge elo={p.elo} />
          </div>
        </div>
        <div className="profile-meta">
          <span><Icon name="bolt" size={14} /> {p.streak}-week streak</span>
          <span>{p.wins} wins · {p.losses} losses</span>
        </div>
        <div className="tier-progress">
          <div className="progress-track" aria-hidden="true">
            <span style={{ width: `${tier.progress * 100}%` }} />
          </div>
          <p className="tiny">
            {tier.next ? `${tier.next.min - p.elo} ELO to ${tier.next.name}` : 'Top tier reached'}
          </p>
        </div>
        {!isMe && (
          <div className="profile-actions">
            <a className="button" href={appLink('duels', p.id)}>
              <Icon name="duel" size={16} /> Challenge
            </a>
            <button type="button" className="secondary" disabled={Boolean(nudged[p.id])} onClick={() => nudge(p.id)}>
              <Icon name="bell" size={16} /> {nudged[p.id] ? 'Nudged' : 'Nudge'}
            </button>
          </div>
        )}
      </section>

      <div className="profile-stats">
        <div className="card big-stat">
          <span className="mono tiny">best style</span>
          <strong>{p.bestScore}</strong>
        </div>
        <div className="card big-stat">
          <span className="mono tiny">top racket speed</span>
          <strong>
            {p.topSpeed}
            <small>mph</small>
          </strong>
        </div>
        <div className="card big-stat">
          <span className="mono tiny">rating</span>
          <strong>{p.elo}</strong>
        </div>
      </div>

      {isMe && <>
        <ProfileSettings />
        <a className="mobile-play-link card" href={appLink('play')}>
          <span className="mobile-play-icon"><Icon name="play" size={20} /></span>
          <span><strong>Higher or lower</strong><small className="muted">Your daily swing challenge</small></span>
          <span aria-hidden="true">→</span>
        </a>
        <p><a className="muted small" href="#/about">About Hot Swing</a></p>
        <PhoneInstall />
        <h2 className="section-label mono">saved sessions · {sessions.length}</h2>
        <p className="muted small">Summaries stay on this device. To replay after reopening the app, choose the original clip again.</p>
        {!sessions.length && <a className="button secondary" href={appLink('analyze')}>Analyze your first session</a>}
        <div className="saved-sessions">
          {sessions.map((session) => <article className="card saved-session" key={session.id}>
            <div className="saved-session-heading"><strong>{session.fileName}</strong><span className="mono">{session.score ?? '–'}<small className="muted"> /100</small></span></div>
            <p className="muted tiny">{new Date(session.at).toLocaleString()} · {session.swings} swing{session.swings === 1 ? '' : 's'} · {session.scored} scored</p>
            <p className="small">{session.racketSpeed !== null ? `Estimated top racket speed: ${Math.round(session.racketSpeed)} mph` : session.handSpeed !== null ? `Estimated top hand speed: ${Math.round(session.handSpeed)} mph` : 'Speed unavailable'}</p>
            {session.feedback && <p className="small"><strong>Next session: </strong>{session.feedback}</p>}
          </article>)}
        </div>
      </>}

      <h2 className="section-label mono">badges · {earnedBadges.length} earned</h2>
      <div className="badge-grid">
        {earnedBadges.map(([key, badge]) => <Badge key={key} badge={badge} earned />)}
      </div>
      {!earnedBadges.length && <p className="muted small">Your first badge starts with a swing.</p>}
      {lockedBadges.length > 0 && <details className="badge-locked" key={p.id}>
        <summary><span>{lockedBadges.length} badges to unlock</span><Icon name="chevron" size={16} /></summary>
        <div className="badge-grid">
          {lockedBadges.map(([key, badge]) => <Badge key={key} badge={badge} earned={false} />)}
        </div>
      </details>}

      <h2 className="section-label mono">recent swings</h2>
      {swings.length === 0 && <p className="muted small">No posted swings yet.</p>}
      <div className="swing-grid">
        {swings.map((s) => (
          <div key={s.id} className="card swing-tile">
            <PoseThumb pose={s.pose} />
            <div className="swing-tile-foot">
              <strong className="mono">{s.score ?? '–'}</strong>
              <span className="muted tiny">{s.ago}</span>
            </div>
          </div>
        ))}
      </div>

      <h2 className="section-label mono">duel history · {record.length}</h2>
      {record.length === 0 && <p className="muted small">No finished duels yet.</p>}
      {record.map((d) => {
        const mine = d.challenger === p.id
        const rival = player(mine ? d.opponent : d.challenger)
        const delta = mine ? d.elo.a : d.elo.b
        return (
          <a key={d.id} className="card history-row" href={appLink('duels')}>
            <span className={`result-tag mono ${delta >= 0 ? 'win' : 'loss'}`}>{delta >= 0 ? 'W' : 'L'}</span>
            <span className="grow small">
              vs <strong>{rival.name}</strong> · {d.ago}
            </span>
            <span className={`elo-delta mono ${delta >= 0 ? 'up' : 'down'}`}>
              {delta > 0 ? '+' : ''}
              {delta}
            </span>
          </a>
        )
      })}
    </div>
  )
}
