import { useMemo, useState } from 'react'
import { appLink } from '../../router'
import { ME } from '../demoData'
import SwingFigure from '../SwingFigure'
import { useSocial } from '../store'
import { dayStreak, loadDays, saveDay } from '../higherOrLower'
import { dailyRound, dateKey, demoSwings, hashString, seeded } from '../swingModel'
import { Avatar } from '../ui'

// Higher or lower: a daily game for days off court. Teammates' swings play
// as stick figures; guess which scored higher, or what held a swing back.
// Swings are anonymous (Swing A, Swing B), so nobody's weak swing is shown
// under their name.
// It teaches what the score rewards, so the next session goes better.

const PART_UNITS = { turn: (p) => `${p.turn}°/s`, legs: (p) => `${p.legs}°/s`, path: (p) => `${p.path}°`, contact: (p) => `${p.front} torsos` }

// Why the higher swing won: the part with the biggest points gap.
function higherReason(winner, loser, letter) {
  const gaps = winner.score.parts.map((part, i) => ({ part, gap: part.points - loser.score.parts[i].points }))
  const top = gaps.sort((a, b) => b.gap - a.gap)[0]
  if (!top || top.gap <= 0) return `Swing ${letter} was a little better all round.`
  const unit = PART_UNITS[top.part.id]
  return `Biggest difference: ${top.part.label.toLowerCase()}, ${top.gap} more points (${unit(winner.params)} vs ${unit(loser.params)}).`
}

function HigherQuestion({ question, answer, onAnswer }) {
  const [a, b] = question.swings
  const winner = a.score.total >= b.score.total ? 0 : 1
  return (
    <div className="hol-pair">
      {question.swings.map((swing, i) => {
        const name = `Swing ${'AB'[i]}`
        const picked = answer?.pick === i
        return (
          <div key={swing.id} className={`hol-card card ${answer ? (i === winner ? 'won' : 'lost') : ''}`}>
            <span className="hol-label mono">{name}</span>
            <SwingFigure params={swing.params} label={name} />
            {answer ? (
              <p className="hol-score mono">
                {swing.score.total}
                <span>/100</span>
                {picked && <span className={`hol-mark ${answer.correct ? 'right' : 'wrong'}`}>{answer.correct ? 'your pick ✓' : 'your pick ✗'}</span>}
              </p>
            ) : (
              <button type="button" onClick={() => onAnswer({ pick: i, correct: i === winner })}>
                {name} scored higher
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

function WeakestQuestion({ question, answer, onAnswer }) {
  const { swing } = question
  return (
    <div className="hol-single">
      <div className="hol-card card">
        <span className="hol-label mono">A teammate’s swing</span>
        <SwingFigure params={swing.params} label="A teammate’s swing" />
        {answer && <p className="hol-score mono">{swing.score.total}<span>/100</span></p>}
      </div>
      <div className="hol-options">
        {swing.score.parts.map((part) => {
          const isAnswer = part.id === question.answer
          const state = answer ? (isAnswer ? 'right' : answer.pick === part.id ? 'wrong' : '') : ''
          return (
            <button
              key={part.id}
              type="button"
              className={`hol-option secondary ${state}`}
              disabled={Boolean(answer)}
              onClick={() => onAnswer({ pick: part.id, correct: isAnswer })}
            >
              <span>{part.label}</span>
              {answer && <span className="mono">{part.points} / {part.max}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default function Play() {
  const { players } = useSocial()
  const today = dateKey()
  const round = useMemo(() => dailyRound(demoSwings(players.filter((p) => p.id !== ME)), today), [players, today])
  const [answers, setAnswers] = useState(() => loadDays()[today] ?? [])
  const step = answers.length
  const [showing, setShowing] = useState(Math.min(step, round.length - 1))
  const question = round[showing]
  const answer = answers[showing] ?? null
  const finished = answers.length >= round.length
  const correct = answers.filter((a) => a.correct).length
  const streak = dayStreak({ ...loadDays(), [today]: answers }, today)

  // Teammates' results today (demo), from the same daily seed.
  const team = useMemo(() => {
    const random = seeded(hashString(`team-${today}`))
    return players
      .filter((p) => p.id !== ME)
      .slice(0, 5)
      .map((p) => ({ player: p, correct: 2 + Math.floor(random() * 4) }))
      .sort((x, y) => y.correct - x.correct)
  }, [players, today])

  function choose(result) {
    const next = [...answers, result]
    setAnswers(next)
    saveDay(today, next)
  }

  let explanation = null
  if (answer && question.kind === 'higher') {
    const [a, b] = question.swings
    const [win, lose] = a.score.total >= b.score.total ? [a, b] : [b, a]
    explanation = higherReason(win, lose, win === a ? 'A' : 'B')
  } else if (answer && question.kind === 'weakest') {
    const part = question.swing.score.parts.find((p) => p.id === question.answer)
    explanation = `${part.label}: ${part.points} of ${part.max}, ${part.observed}. ${part.feedback}`
  }

  return (
    <div className="page play-page">
      <header className="page-head">
        <div>
          <span className="eyebrow mono">daily · no court needed</span>
          <h1>Higher or lower</h1>
          <p className="muted">Five quick calls on anonymous swings from your team. Learn what the score rewards, then use it next session.</p>
        </div>
        <div className="hol-stats mono">
          <span>{streak} day streak</span>
          <span>{correct} / {round.length} today</span>
        </div>
      </header>

      <div className="hol-progress" aria-label={`Question ${showing + 1} of ${round.length}`}>
        {round.map((_, i) => (
          <button
            key={i}
            type="button"
            className={`hol-dot ${answers[i] ? (answers[i].correct ? 'right' : 'wrong') : ''} ${i === showing ? 'current' : ''}`}
            disabled={i > step || (i === step && finished)}
            onClick={() => setShowing(i)}
            aria-label={`Question ${i + 1}${answers[i] ? (answers[i].correct ? ', right' : ', wrong') : ''}`}
          />
        ))}
      </div>

      {question && (
        <section className="card hol-question brackets">
          <h2>{question.kind === 'higher' ? 'Which swing scored higher?' : 'What held this swing back?'}</h2>
          <p className="muted small">
            {question.kind === 'higher'
              ? 'Watch the turn, the legs, how the hand rises through contact and how far in front it meets the ball.'
              : 'Pick the part that earned the smallest share of its points.'}
          </p>
          {question.kind === 'higher'
            ? <HigherQuestion key={showing} question={question} answer={answer} onAnswer={choose} />
            : <WeakestQuestion key={showing} question={question} answer={answer} onAnswer={choose} />}
          {answer && (
            <div className="hol-reveal">
              <p><strong>{answer.correct ? 'Nice call.' : 'Not this time.'}</strong> {explanation}</p>
              {showing < round.length - 1 && (
                <button type="button" onClick={() => setShowing(showing + 1)}>
                  Next
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {finished && (
        <section className="card hol-done">
          <div>
            <span className="eyebrow mono">today’s round</span>
            <p className="big-score">{correct}<span>/{round.length}</span></p>
            <p className="muted small">A new round comes out tomorrow. {streak > 1 ? `Keep your ${streak}-day streak going.` : 'Come back tomorrow to make it a 2-day streak.'}</p>
            <a className="button" href={appLink('analyze')}>Back on court? Analyze a clip</a>
          </div>
          <div>
            <span className="eyebrow mono">team today</span>
            <ol className="hol-team">
              {[...team, { player: players.find((p) => p.id === ME), correct, you: true }]
                .sort((x, y) => y.correct - x.correct)
                .map((row) => (
                  <li key={row.player.id} className={row.you ? 'you' : ''}>
                    <Avatar player={row.player} size={28} />
                    <span>{row.you ? 'You' : row.player.name.split(' ')[0]}</span>
                    <span className="mono">{row.correct} / {round.length}</span>
                  </li>
                ))}
            </ol>
          </div>
        </section>
      )}
    </div>
  )
}
