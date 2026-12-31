import { useMemo } from 'react'
import SwingAnalyzer from '../../components/SwingAnalyzer'
import { appLink } from '../../router'
import { DUEL_MODES } from '../demoData'
import { entryProblem } from '../duels'
import { useSocial } from '../store'

export default function AnalyzePage({ duelId = null, active = true }) {
  const { share, team, duels, player, answerDuel, saveSession, earlierClips } = useSocial()
  // Opened from "Film your entry": the analyzer checks the clip against the task.
  const duel = duels.find((d) => d.id === duelId && d.status === 'yours') ?? null
  const rival = duel ? player(duel.challenger) : null
  // Built once per duel, so the analyzer doesn't redo its checks every frame.
  const rivalName = rival?.name.split(' ')[0]
  const duelInfo = useMemo(
    () => (duel ? { task: duel.task, rival: rivalName, earlier: earlierClips } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [duel?.id, rivalName, earlierClips],
  )
  return (
    <div className="page analyze-page">
      <header className="page-head">
        <div>
          <span className="eyebrow mono">{duel ? 'duel entry' : 'studio'}</span>
          <h1>{duel ? `Answer ${rival.name.split(' ')[0]}’s duel` : 'Analyze a session'}</h1>
          <p className="muted">
            {duel
              ? `${DUEL_MODES[duel.mode].name}. Film the task below in a fresh clip, then analyze it.`
              : `Analyze a clip, then post your overall score to ${team.name}.`}
          </p>
        </div>
      </header>
      <div className="studio brackets">
        <SwingAnalyzer
          active={active}
          onSession={saveSession}
          duel={duelInfo}
          onDuelEntry={(entry) => {
            // Checked here too, so a reused clip is refused however it got here.
            if (!duel) return 'This duel has already been entered.'
            const problem = entryProblem(entry, earlierClips)
            if (problem) return problem
            answerDuel(duel.id, entry)
            window.location.hash = appLink('duels')
            return null
          }}
          onShare={(post) => {
            share(post)
            window.location.hash = appLink('feed')
          }}
        />
      </div>
    </div>
  )
}
