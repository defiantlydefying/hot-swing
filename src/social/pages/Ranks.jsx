import { useState } from 'react'
import { appLink } from '../../router'
import { ME } from '../demoData'
import { useSocial } from '../store'
import { Avatar, TierBadge } from '../ui'

const BOARDS = [
  { key: 'elo', label: 'ELO', unit: '' },
  { key: 'bestScore', label: 'Best style', unit: '' },
  { key: 'topSpeed', label: 'Top speed', unit: ' mph' },
  { key: 'streak', label: 'Streak', unit: ' wk' },
]

export default function Ranks() {
  const { ranked, team } = useSocial()
  const [board, setBoard] = useState(BOARDS[0])
  const rows = ranked(board.key)
  const podium = rows.slice(0, 3)
  return (
    <div className="page ranks-page">
      <header className="page-head">
        <div>
          <span className="eyebrow mono"><span className="rank-team">{team.name} · </span>this season</span>
          <h1>Leaderboard</h1>
        </div>
      </header>
      <div className="segmented" role="tablist" aria-label="Leaderboard">
        {BOARDS.map((b) => (
          <button
            key={b.key}
            type="button"
            role="tab"
            aria-selected={board.key === b.key}
            className={board.key === b.key ? 'on' : ''}
            onClick={() => setBoard(b)}
          >
            {b.label}
          </button>
        ))}
      </div>

      <div className="podium rank-results" key={`podium-${board.key}`}>
        {[podium[1], podium[0], podium[2]].map((p, i) =>
          p ? (
            <a key={p.id} href={appLink('profile', p.id)} className={`podium-spot place-${[2, 1, 3][i]}`}>
              <Avatar player={p} size={[56, 72, 56][i]} ring={i === 1} />
              <strong>{p.name.split(' ')[0]}</strong>
              <span className="mono podium-value">
                {p[board.key]}
                {board.unit}
              </span>
              <span className="podium-block mono">{[2, 1, 3][i]}</span>
            </a>
          ) : null,
        )}
      </div>

      <ol className="rank-table card rank-results" key={`table-${board.key}`}>
        {rows.map((p, i) => (
          <li key={p.id} className={p.id === ME ? 'me' : ''}>
            <span className="mono rank-num">{String(i + 1).padStart(2, '0')}</span>
            <a className="who grow" href={appLink('profile', p.id)}>
              <Avatar player={p} size={34} />
              <span className="rank-player-copy">
                <strong>{p.name}</strong>
                <span className="rank-player-meta"><span className="muted small">{p.wins}–{p.losses}</span><TierBadge elo={p.elo} showElo={false} /></span>
              </span>
            </a>
            <span className="mono rank-value">
              {p[board.key]}
              {board.unit}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
