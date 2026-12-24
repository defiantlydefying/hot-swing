import { useState } from 'react'
import { appLink } from '../../router'
import { DUEL_MODES, ME } from '../demoData'
import { expectedScore } from '../elo'
import { useAiText } from '../ai'
import { fairSpeeds, MODE_STAT, randomTask } from '../duels'
import { useSocial } from '../store'
import { TaskChips } from '../ui'
import { AiNote, Avatar, Icon, TierBadge } from '../ui'

// The stats compared in a finished duel. higher: whether a bigger number is better.
const ROWS = [
  { key: 'score', label: 'style', unit: '', higher: true },
  { key: 'speed', label: 'racket mph', handLabel: 'hand mph', unit: '', higher: true },
  { key: 'turn', label: 'body turn °/s', unit: '', higher: true },
  { key: 'legs', label: 'leg drive °/s', unit: '', higher: true },
  { key: 'path', label: 'swing path', unit: '°', higher: true },
]

const signed = (v) => (v > 0 ? `+${v}` : `${v}`)

// Just the numbers Gemini needs for the commentary.
const duelStats = ({ score, speed, speedKind, turn, legs, path }) => ({ score, speed, speedKind, turn, legs, path })

// A finished duel, side by side, like a fighting-game result screen.
export function DuelResult({ duel: raw }) {
  const { player } = useSocial()
  // Both sides on the same kind of speed, as the duel was settled.
  const duel = { ...raw, ...fairSpeeds(raw.a, raw.b) }
  const handSpeeds = duel.a.speedKind === 'hand'
  const a = player(duel.challenger)
  const b = player(duel.opponent)
  const stat = MODE_STAT[duel.mode] ?? 'score'
  const aWon = duel.a[stat] > duel.b[stat]
  const bWon = duel.b[stat] > duel.a[stat]
  const you = duel.challenger === ME ? 'a' : duel.opponent === ME ? 'b' : null
  const firstName = (p, side) => (side === you ? 'you' : p.name.split(' ')[0])
  const commentary = useAiText(
    'duel',
    { mode: duel.mode, a: duelStats(duel.a), b: duelStats(duel.b), you },
    { A: firstName(a, 'a'), B: firstName(b, 'b') },
  )
  return (
    <div className="duel-result">
      <div className="duel-sides">
        <a href={appLink('profile', a.id)} className={`duel-side ${aWon ? 'won' : ''}`}>
          <Avatar player={a} size={52} ring={aWon} />
          <strong>{a.name}</strong>
          <span className={`elo-delta mono ${duel.elo.a >= 0 ? 'up' : 'down'}`}>{signed(duel.elo.a)} ELO</span>
        </a>
        <span className="vs mono">vs</span>
        <a href={appLink('profile', b.id)} className={`duel-side ${bWon ? 'won' : ''}`}>
          <Avatar player={b} size={52} ring={bWon} />
          <strong>{b.name}</strong>
          <span className={`elo-delta mono ${duel.elo.b >= 0 ? 'up' : 'down'}`}>{signed(duel.elo.b)} ELO</span>
        </a>
      </div>
      <div className="duel-rows">
        {ROWS.map((row) => {
          const va = duel.a[row.key]
          const vb = duel.b[row.key]
          const aBetter = row.higher ? va > vb : va < vb
          const bBetter = row.higher ? vb > va : vb < va
          const total = Math.abs(va) + Math.abs(vb) || 1
          // For "lower is better" stats, the better side gets the bigger bar.
          const shareA = row.higher ? Math.abs(va) / total : Math.abs(vb) / total
          return (
            <div key={row.key} className="duel-row">
              <span className={`mono val ${aBetter ? 'better' : ''}`}>
                {va}
                {row.unit}
              </span>
              <div className="tug" aria-hidden="true">
                <span className={`left ${aBetter ? 'better' : ''}`} style={{ width: `${shareA * 100}%` }} />
                <span className={`right ${bBetter ? 'better' : ''}`} style={{ width: `${(1 - shareA) * 100}%` }} />
              </div>
              <span className={`mono val ${bBetter ? 'better' : ''}`}>
                {vb}
                {row.unit}
              </span>
              <span className="row-label mono">{handSpeeds && row.handLabel ? row.handLabel : row.label}</span>
            </div>
          )
        })}
      </div>
      {commentary ? (
        <AiNote label="AI commentator">{commentary}</AiNote>
      ) : (
        duel.commentary && <AiNote label="Recap" ai={false}>{duel.commentary}</AiNote>
      )}
    </div>
  )
}

function NewDuel({ preset, onClose }) {
  const { players, me, challenge } = useSocial()
  const [opponent, setOpponent] = useState(preset ?? null)
  const [mode, setMode] = useState('style')
  // Drawn when the duel is created; both players have to film it.
  const [task, setTask] = useState(() => randomTask())
  const rivals = players.filter((p) => p.id !== ME)
  const chosen = rivals.find((p) => p.id === opponent)
  const odds = chosen ? Math.round(expectedScore(me.elo, chosen.elo) * 100) : null
  return (
    <section className="card new-duel brackets">
      <div className="new-duel-head">
        <h2>New duel</h2>
        <button type="button" className="secondary" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="eyebrow mono">1 · pick a rival</p>
      <div className="rival-grid">
        {rivals.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`rival ${opponent === p.id ? 'on' : ''}`}
            onClick={() => setOpponent(p.id)}
            aria-pressed={opponent === p.id}
          >
            <Avatar player={p} size={40} />
            <span className="small">{p.name.split(' ')[0]}</span>
            <span className="mono tiny">{p.elo}</span>
          </button>
        ))}
      </div>
      <p className="eyebrow mono">2 · pick the rules</p>
      <div className="mode-list">
        {Object.entries(DUEL_MODES).map(([key, m]) => (
          <button
            key={key}
            type="button"
            className={`mode ${mode === key ? 'on' : ''}`}
            onClick={() => setMode(key)}
            aria-pressed={mode === key}
          >
            <strong>{m.name}</strong>
            <span className="muted small">{m.text}</span>
          </button>
        ))}
      </div>
      <p className="eyebrow mono">3 · the task</p>
      <div className="task-pick">
        <TaskChips task={task} />
        <button type="button" className="chip-button" onClick={() => setTask(randomTask())}>
          Draw again
        </button>
      </div>
      <p className="muted small">
        You both film these strokes, in this order, in a fresh clip. Only those strokes count, and a clip already used in a duel is refused.
      </p>
      <div className="new-duel-foot">
        <p className="muted small">
          {chosen
            ? `Win chance by rating: ${odds}%. Beat a higher-rated rival for more ELO.`
            : 'Pick a rival to see your odds.'}
        </p>
        <button
          type="button"
          disabled={!chosen}
          onClick={() => {
            challenge(chosen.id, mode, task)
            onClose()
          }}
        >
          <Icon name="duel" size={16} /> Send challenge
        </button>
      </div>
    </section>
  )
}

function PendingRow({ duel, mine }) {
  const { player } = useSocial()
  const rival = player(mine ? duel.opponent : duel.challenger)
  return (
    <article className="card pending">
      <Avatar player={rival} size={42} />
      <div className="grow">
        <strong>{rival.name}</strong> <TierBadge elo={rival.elo} />
        <p className="muted small">
          {DUEL_MODES[duel.mode].name} · {duel.ago}
          {duel.note ? ` · “${duel.note}”` : ''}
        </p>
        {duel.task && <TaskChips task={duel.task} small />}
      </div>
      {mine ? (
        <span className="chip mono">waiting</span>
      ) : (
        <a className="button" href={appLink('analyze', duel.id)}>
          Film your entry
        </a>
      )}
    </article>
  )
}

export default function Duels({ id }) {
  const { duels } = useSocial()
  // Arriving from a "Challenge" button opens the picker with that rival chosen.
  const [composing, setComposing] = useState(Boolean(id))
  const yours = duels.filter((d) => d.status === 'yours')
  const theirs = duels.filter((d) => d.status === 'theirs')
  const done = duels.filter((d) => d.status === 'done')
  return (
    <div className="page duels-page">
      <header className="page-head">
        <div>
          <span className="eyebrow mono">1v1</span>
          <h1>Duels</h1>
        </div>
        {!composing && (
          <button type="button" onClick={() => setComposing(true)}>
            <Icon name="plus" size={16} /> New duel
          </button>
        )}
      </header>
      {composing && <NewDuel preset={id} onClose={() => setComposing(false)} />}

      <h2 className="section-label mono">your move · {yours.length}</h2>
      {yours.length === 0 && <p className="muted small">Nothing waiting on you.</p>}
      {yours.map((d) => (
        <PendingRow key={d.id} duel={d} mine={false} />
      ))}

      <h2 className="section-label mono">waiting on them · {theirs.length}</h2>
      {theirs.map((d) => (
        <PendingRow key={d.id} duel={d} mine />
      ))}

      <h2 className="section-label mono">finished</h2>
      {done.map((d) => (
        <article key={d.id} className="card post">
          <header className="post-head">
            <span className="eyebrow mono">
              {DUEL_MODES[d.mode].name} · {d.ago}
            </span>
          </header>
          <DuelResult duel={d} />
        </article>
      ))}
    </div>
  )
}
