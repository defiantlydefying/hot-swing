import { useEffect, useRef, useState } from 'react'
import { loadDays } from '../higherOrLower'
import { dateKey, ROUND_LENGTH } from '../swingModel'
import { appLink } from '../../router'
import { DUEL_MODES } from '../demoData'
import { useAiText } from '../ai'
import { useSocial } from '../store'
import { AiNote, Avatar, Icon, PoseThumb, Stat, TierBadge } from '../ui'
import { DuelResult } from './Duels'

const signed = (v) => (v > 0 ? `+${v}` : `${v}`)

// The off-court game, right under who's on court: the thing to do on a
// day without a session. Shows how far today's round has got.
function PlayCard() {
  const today = loadDays()[dateKey()] ?? []
  const done = today.length >= ROUND_LENGTH
  const right = today.filter((a) => a.correct).length
  return (
    <a className="card play-card brackets" href={appLink('play')}>
      <span className="play-card-icon" aria-hidden="true">
        <Icon name="play" size={22} />
      </span>
      <span className="play-card-text">
        <span className="eyebrow mono">off court today?</span>
        <strong>Higher or lower</strong>
        <span className="muted small">
          {done
            ? `You got ${right} of ${ROUND_LENGTH} today. A new round comes out tomorrow.`
            : today.length
              ? `${today.length} of ${ROUND_LENGTH} done. Finish today’s round.`
              : 'Five quick calls on anonymous swings from your team. A new round every day.'}
        </span>
      </span>
      <span className="button play-card-go">{done ? 'See results' : today.length ? 'Keep going' : 'Play today’s round'}</span>
    </a>
  )
}

// The current time, updated every `ms` milliseconds.
function useNow(ms) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

// "4m", "1h 12m"
function sinceLabel(start, now) {
  const minutes = Math.max(0, Math.floor((now - start) / 60000))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

function OnCourt() {
  const { players, me, checkIn, checkOut, expireCheckIns } = useSocial()
  const now = useNow(15000)
  useEffect(() => {
    expireCheckIns(now)
  }, [now, expireCheckIns])
  // Most recent check-in first, with you at the front when you're on.
  const live = players
    .filter((p) => p.onCourt !== null)
    .sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : b.onCourt - a.onCourt))
  const onNow = me.onCourt !== null
  return (
    <section className="on-court" aria-label="On court now">
      <div className="on-court-head">
        <span className="eyebrow mono">
          <span className="live-dot" /> on court now
        </span>
        <button type="button" className={`chip-button ${onNow ? 'on' : 'accent'}`} onClick={onNow ? checkOut : checkIn}>
          {onNow ? `Done · ${sinceLabel(me.onCourt, now)}` : 'I’m on court'}
        </button>
      </div>
      <div className="on-court-list">
        {live.map((p) => (
          <a key={p.id} href={appLink('profile', p.id)} className="on-court-item">
            <Avatar player={p} size={46} ring />
            <span className="small">{p.id === me.id ? 'You' : p.name.split(' ')[0]}</span>
            <span className="mono tiny">{sinceLabel(p.onCourt, now)}</span>
          </a>
        ))}
        {live.length === 0 && <p className="muted small">Nobody yet. Be first out there.</p>}
      </div>
    </section>
  )
}

function HotSwingOfTheDay() {
  const { hotSwing, player } = useSocial()
  const p = player(hotSwing.playerId)
  const caption = useAiText('caption', { score: hotSwing.score, ...hotSwing.stats }, { P: p.name.split(' ')[0] })
  return (
    <article className="card hot-swing brackets">
      <div className="hot-swing-art">
        <PoseThumb pose={hotSwing.pose} />
        <span className="hud-chip mono">follow through</span>
      </div>
      <div className="hot-swing-body">
        <span className="eyebrow mono">hot swing of the day</span>
        <a className="who" href={appLink('profile', p.id)}>
          <Avatar player={p} size={34} />
          <strong>{p.name}</strong>
          <TierBadge elo={p.elo} showElo={false} />
        </a>
        <div className="big-score">
          {hotSwing.score}
          <span>/100</span>
        </div>
        <div className="stat-row">
          <Stat label={hotSwing.stats.speedKind === 'hand' ? 'hand' : 'racket'} value={hotSwing.stats.speed} unit="mph" />
          <Stat label="path" value={signed(hotSwing.stats.path)} unit="°" />
          <Stat label="turn" value={hotSwing.stats.turn} unit="°/s" />
        </div>
        {caption ? (
          <AiNote label="AI caption">{caption}</AiNote>
        ) : (
          <AiNote label="Caption" ai={false}>{hotSwing.caption}</AiNote>
        )}
      </div>
    </article>
  )
}

// How long ago a comment you wrote was posted.
function agoLabel(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / (24 * 60))}d`
}

// Top-level comments with their replies underneath, oldest first. replyTo
// can point at a reply; it still goes in the thread of the top comment.
function threads(comments) {
  const byId = new Map(comments.map((c) => [c.id, c]))
  const rootOf = (c) => {
    let current = c
    for (let hops = 0; current.replyTo && byId.has(current.replyTo) && hops < comments.length; hops += 1) {
      current = byId.get(current.replyTo)
    }
    return current
  }
  const roots = comments.filter((c) => rootOf(c) === c)
  return roots.map((root) => ({ root, replies: comments.filter((c) => c !== root && rootOf(c) === root) }))
}

// answering: the name of the person a reply answers, when it isn't the
// thread's first comment.
function CommentItem({ comment, answering, onReply, replyingTo }) {
  const { player } = useSocial()
  const who = player(comment.playerId)
  return (
    <div className="comment">
      <Avatar player={who} size={28} />
      <div className="comment-body">
        <span className="comment-head">
          <a href={appLink('profile', who.id)}>{who.name}</a>
          {answering && <span className="replied-to small"> ▸ {answering}</span>}
          <span className="muted small"> · {comment.ago ?? agoLabel(comment.at)}</span>
        </span>
        <p>{comment.text}</p>
        <button
          type="button"
          className={`reply-button ${replyingTo ? 'on' : ''}`}
          onClick={onReply}
          aria-label={`Reply to ${who.name}`}
        >
          Reply
        </button>
      </div>
    </div>
  )
}

function Comments({ post, comments }) {
  const { player, addComment } = useSocial()
  const [text, setText] = useState('')
  // The comment you're replying to, or null for a new comment.
  const [replyTo, setReplyTo] = useState(null)
  const inputRef = useRef(null)
  const firstName = (c) => player(c.playerId).name.split(' ')[0]
  const target = replyTo && comments.find((c) => c.id === replyTo)
  const targetName = target ? firstName(target) : null
  // Who a reply answers, shown when it isn't the thread's first comment.
  const answeringName = (reply, root) => {
    const parent = reply.replyTo !== root.id && comments.find((c) => c.id === reply.replyTo)
    return parent ? firstName(parent) : null
  }
  const startReply = (id) => {
    setReplyTo((current) => (current === id ? null : id))
    inputRef.current?.focus()
  }
  const send = (event) => {
    event.preventDefault()
    if (!text.trim()) return
    addComment(post.id, text, replyTo)
    setText('')
    setReplyTo(null)
  }
  return (
    <section className="comments" id={`comments-${post.id}`} aria-label="Comments">
      {comments.length === 0 && <p className="muted small">No comments yet. Say something nice.</p>}
      {comments.length > 0 && (
        <ul className="comment-list">
          {threads(comments).map(({ root, replies }) => (
            <li key={root.id}>
              <CommentItem comment={root} onReply={() => startReply(root.id)} replyingTo={replyTo === root.id} />
              {replies.length > 0 && (
                <ul className="comment-replies" aria-label={`Replies to ${player(root.playerId).name}`}>
                  {replies.map((reply) => (
                    <li key={reply.id}>
                      <CommentItem
                        comment={reply}
                        answering={answeringName(reply, root)}
                        onReply={() => startReply(reply.id)}
                        replyingTo={replyTo === reply.id}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="comment-form" onSubmit={send}>
        {target && (
          <span className="replying-to small">
            Replying to <strong>{targetName}</strong>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
              ×
            </button>
          </span>
        )}
        <div className="comment-row">
          <input
            ref={inputRef}
            type="text"
            value={text}
            maxLength={200}
            placeholder={target ? `Reply to ${targetName}` : 'Add a comment'}
            aria-label={target ? `Reply to ${targetName}` : 'Add a comment'}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="chip-button accent" disabled={!text.trim()}>
            {target ? 'Reply' : 'Post'}
          </button>
        </div>
      </form>
    </section>
  )
}

function SwingPost({ post }) {
  const { player, giveKudos, kudosGiven, commentsFor } = useSocial()
  const [open, setOpen] = useState(false)
  const p = player(post.playerId)
  const given = Boolean(kudosGiven[post.id])
  const comments = commentsFor(post)
  return (
    <article className="card post">
      <header className="post-head">
        <a className="who" href={appLink('profile', p.id)}>
          <Avatar player={p} size={38} />
          <span>
            <strong>{p.name}</strong>
            <span className="muted small"> analyzed {post.swings} swing{post.swings === 1 ? '' : 's'} · {post.ago}</span>
          </span>
        </a>
      </header>
      {post.caption && <p className="post-caption">{post.caption}</p>}
      <div className="post-body">
        <div className="post-thumb">
          <PoseThumb pose={post.pose} />
        </div>
        <div className="post-stats">
          <div className="score-line">
            <span className="mono tiny">overall style</span>
            <strong>{post.score ?? '–'}</strong>
          </div>
          <div className="stat-row">
            <Stat label={post.stats.speedKind === 'hand' ? 'top hand' : 'top racket'} value={post.stats.speed} unit="mph" />
            <Stat label="path" value={post.stats.path === null ? null : signed(post.stats.path)} unit="°" />
            <Stat label="turn" value={post.stats.turn} unit="°/s" />
          </div>
        </div>
      </div>
      <footer className="post-actions">
        <button type="button" className={`chip-button ${given ? 'on' : ''}`} onClick={() => giveKudos(post.id)} aria-pressed={given}>
          <Icon name="heart" size={16} /> {post.kudos} kudos
        </button>
        <button
          type="button"
          className={`chip-button comment-toggle ${open ? 'open' : ''}`}
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={`comments-${post.id}`}
          aria-label={`${comments.length} comment${comments.length === 1 ? '' : 's'}, ${open ? 'hide' : 'show'}`}
        >
          <Icon name="comment" size={16} /> {comments.length}
        </button>
        {p.id !== 'you' && (
          <a className="chip-button accent" href={appLink('duels', p.id)}>
            <Icon name="duel" size={16} /> Challenge
          </a>
        )}
      </footer>
      {open && <Comments post={post} comments={comments} />}
    </article>
  )
}

function DuelPost({ post }) {
  const { duels } = useSocial()
  const duel = duels.find((d) => d.id === post.duelId)
  if (!duel) return null
  return (
    <article className="card post">
      <header className="post-head">
        <span className="eyebrow mono">
          {DUEL_MODES[duel.mode].name} · {post.ago}
        </span>
      </header>
      <DuelResult duel={duel} />
    </article>
  )
}

function RecapPost({ post }) {
  const { team, player } = useSocial()
  const first = (id) => player(id)?.name.split(' ')[0]
  const { fastest, streak, ...numbers } = post.stats
  const recap = useAiText(
    'recap',
    { ...numbers, fastestMph: fastest?.mph, streakWeeks: streak?.weeks },
    { TEAM: team.name, FAST: first(fastest?.playerId), STREAK: first(streak?.playerId) },
  )
  return (
    <article className="card post recap">
      <header className="post-head">
        <span className="team-mark mono">{team.name.split(' ').map((w) => w[0]).join('')}</span>
        <span>
          <strong>{team.name}</strong>
          <span className="muted small"> · {post.week} recap</span>
        </span>
      </header>
      {recap ? (
        <AiNote label="AI team recap">{recap}</AiNote>
      ) : (
        <AiNote label="Team recap" ai={false}>{post.text}</AiNote>
      )}
    </article>
  )
}

function NudgePost({ post }) {
  const { player, nudge, nudged } = useSocial()
  const p = player(post.playerId)
  const sent = Boolean(nudged[p.id])
  return (
    <article className="card post nudge">
      <Avatar player={p} size={38} />
      <p>
        <strong>{p.name.split(' ')[0]}</strong> hasn’t hit this week. Their streak resets Sunday.
      </p>
      <button type="button" className="secondary" disabled={sent} onClick={() => nudge(p.id)}>
        <Icon name="bell" size={16} /> {sent ? 'Nudged' : 'Nudge'}
      </button>
    </article>
  )
}

function TeamChallenge() {
  const { team } = useSocial()
  const c = team.challenge
  return (
    <section className="card side-card">
      <span className="eyebrow mono">team challenge</span>
      <h3>{c.title}</h3>
      <p className="muted small">{c.text}</p>
      <div className="progress-track" aria-label={`${c.progress} of ${c.goal}`}>
        <span style={{ width: `${(c.progress / c.goal) * 100}%` }} />
      </div>
      <p className="mono tiny">
        {c.progress} / {c.goal} swings · ends in {c.endsIn}
      </p>
    </section>
  )
}

function DuelInbox() {
  const { duels, player } = useSocial()
  const yours = duels.filter((d) => d.status === 'yours')
  return (
    <section className="card side-card">
      <span className="eyebrow mono">your move</span>
      {yours.length === 0 && <p className="muted small">No duels waiting on you.</p>}
      {yours.map((d) => {
        const p = player(d.challenger)
        return (
          <a key={d.id} className="inbox-row" href={appLink('duels')}>
            <Avatar player={p} size={30} />
            <span className="small">
              <strong>{p.name.split(' ')[0]}</strong> sent a {DUEL_MODES[d.mode].name.toLowerCase()}
            </span>
          </a>
        )
      })}
    </section>
  )
}

function MiniRanks() {
  const { ranked } = useSocial()
  return (
    <section className="card side-card">
      <span className="eyebrow mono">team ranks</span>
      <ol className="mini-ranks">
        {ranked('elo').slice(0, 5).map((p, i) => (
          <li key={p.id} className={p.id === 'you' ? 'me' : ''}>
            <span className="mono rank-num">{i + 1}</span>
            <Avatar player={p} size={26} />
            <span className="small grow">{p.name}</span>
            <span className="mono small">{p.elo}</span>
          </li>
        ))}
      </ol>
      <a className="small" href={appLink('ranks')}>
        Full leaderboard →
      </a>
    </section>
  )
}

export default function Feed() {
  const { posts, me, team } = useSocial()
  return (
    <div className="page feed-page">
      <header className="page-head">
        <div>
          <span className="eyebrow mono">{team.name}</span>
          <h1>Team feed</h1>
        </div>
        <div className="head-chips">
          <span className="chip mono" title="Weeks in a row with at least one analyzed swing">
            <Icon name="bolt" size={15} /> {me.streak}-week streak
          </span>
          <a className="button" href={appLink('analyze')}>
            <Icon name="plus" size={16} /> Post a swing
          </a>
        </div>
      </header>
      <div className="feed-layout">
        <div className="feed-main">
          <OnCourt />
          <PlayCard />
          <HotSwingOfTheDay />
          {posts.map((post) => {
            if (post.type === 'swing') return <SwingPost key={post.id} post={post} />
            if (post.type === 'duel') return <DuelPost key={post.id} post={post} />
            if (post.type === 'recap') return <RecapPost key={post.id} post={post} />
            if (post.type === 'nudge') return <NudgePost key={post.id} post={post} />
            return null
          })}
        </div>
        <div className="feed-side">
          <TeamChallenge />
          <DuelInbox />
          <MiniRanks />
        </div>
      </div>
    </div>
  )
}
