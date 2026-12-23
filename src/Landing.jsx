import SwingAnalyzer from './components/SwingAnalyzer'

const STEPS = [
  {
    title: 'Film from the side',
    text: 'Prop your phone on a fence or bag, about level with your hips. Keep your whole body in frame. 60 fps is great if your phone has it.',
  },
  {
    title: 'Drop in the clip',
    text: 'Long clips with lots of swings are fine. Everything runs in your browser, so the video never leaves your device.',
  },
  {
    title: 'Every swing is found',
    text: 'A quick first pass spots each swing, then each one is tracked frame by frame. The first ones are ready while the rest are still loading.',
  },
  {
    title: 'Replay and score',
    text: 'Watch your skeleton, racket and swing trail, then check your racket speed, body turn, leg drive, swing path and style score.',
  },
]

const COMING_SOON = [
  { code: 'DUEL', title: 'Head-to-head duels', text: 'Send a swing to a friend. Higher style score takes the round and the ELO.' },
  { code: 'RANK', title: 'Team leaderboards', text: 'Weekly ranks for your high school team, plus a Hot Swing of the Day.' },
  { code: 'STRK', title: 'Streaks and kudos', text: 'Keep a weekly hitting streak and see who is on court right now.' },
]

const FAQ = [
  {
    q: 'Does my video get uploaded anywhere?',
    a: 'No. The pose model runs in your browser, and the clip stays on your device. Close the tab and it is gone.',
  },
  {
    q: 'What kind of clip works best?',
    a: 'A side view with your whole body in frame and decent light. Clips with several swings are fine. If you are small in the frame, Clip settings has a Focus on player option.',
  },
  {
    q: 'How accurate is the racket speed?',
    a: 'It finds your racket in the video and estimates how fast its sweet spot moves through contact. It is measured in the picture, so it is most accurate filmed from the side, and it is not ball speed. When the racket cannot be followed, you get your hand speed instead, which is lower. It is best for comparing your own swings filmed the same way.',
  },
  {
    q: 'Why is the style score called experimental?',
    a: 'It scores four things research links to better groundstrokes: how fast your body turns, how hard your legs drive, a low-to-high swing path, and meeting the ball in front. The targets are game rules, not official coaching standards, and camera angle affects them.',
  },
  {
    q: 'My clip is in slow motion. Does that work?',
    a: 'Yes. Set Clip speed in Clip settings to match (iPhone slo-mo is usually ¼ or ⅛), so speeds are measured in real time.',
  },
]

function Logo({ small = false }) {
  return (
    <a className={`logo ${small ? 'small' : ''}`} href="#top">
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="27" />
        <path d="M11 19c9 4 13 11 13 13s-4 9-13 13M53 19c-9 4-13 11-13 13s4 9 13 13" />
      </svg>
      hot<span>swing</span>
    </a>
  )
}

function HeroCard() {
  return (
    <div className="hero-art">
      <div className="orbit" aria-hidden="true">
        <div className="orbit-ring" />
        <div className="orbit-ring inner" />
        <svg className="ball" viewBox="0 0 64 64">
          <circle cx="32" cy="32" r="27" />
          <path d="M11 19c9 4 13 11 13 13s-4 9-13 13M53 19c-9 4-13 11-13 13s4 9 13 13" />
        </svg>
        <span className="orbit-dot" />
      </div>
      <div className="example-card brackets" aria-label="Example result card">
        <div className="example-top mono">
          <span>swing 03</span>
          <span className="tag">example</span>
        </div>
        <div className="example-score">
          74<span>/100</span>
        </div>
        <dl>
          <div><dt>Racket speed</dt><dd>54 mph</dd></div>
          <div><dt>Swing path</dt><dd>+18° topspin</dd></div>
          <div><dt>Body turn</dt><dd>690°/s</dd></div>
        </dl>
      </div>
    </div>
  )
}

export default function Landing() {
  return (
    <>
      <nav className="topbar">
        <Logo />
        <div className="nav-links">
          <a href="#how">How it works</a>
          <a href="#faq">FAQ</a>
          <a className="nav-cta" href="#/app/feed">Open the app</a>
        </div>
      </nav>

      <header className="hero" id="top">
        <div className="hero-copy">
          <span className="status-chip mono">
            <span className="live-dot" /> beta · runs on-device
          </span>
          <h1>
            See your swing.
            <br />
            <span className="glow">Feel the heat.</span>
          </h1>
          <p className="lede">
            Drop in a tennis clip and Hot Swing finds every swing, replays it with your skeleton and
            swing trail, and measures your racket speed, body turn, swing path and style.
          </p>
          <div className="hero-actions">
            <a className="button" href="#studio">
              Try it on a clip <span aria-hidden="true">→</span>
            </a>
            <a className="button ghost" href="#/app/feed">
              See the team feed
            </a>
          </div>
          <dl className="hero-specs mono">
            <div><dt>pose points</dt><dd>33 / frame</dd></div>
            <div><dt>analysis</dt><dd>up to 120 fps</dd></div>
            <div><dt>uploads</dt><dd>none</dd></div>
          </dl>
        </div>
        <HeroCard />
      </header>

      <main className="section" id="studio">
        <div className="section-heading">
          <span className="eyebrow mono">01 / studio</span>
          <h2>Try it on a clip</h2>
          <p className="muted">Choose a clip, press Analyze, and the replay starts as soon as the first swings are ready.</p>
        </div>
        <div className="studio brackets">
          <div className="studio-bar mono" aria-hidden="true">
            <span className="rec" /> hot-swing / studio
            <span className="bar-right">on-device</span>
          </div>
          <SwingAnalyzer />
        </div>
      </main>

      <section className="band" id="how">
        <div className="section">
          <div className="section-heading center">
            <span className="eyebrow mono">02 / how it works</span>
            <h2>Four steps to a hot swing</h2>
          </div>
          <ol className="steps">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <span className="step-node mono">{String(i + 1).padStart(2, '0')}</span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section">
        <div className="section-heading center">
          <span className="eyebrow mono">03 / roadmap</span>
          <h2>Better with your team</h2>
          <p className="muted">Hot Swing is turning into a game for high school tennis teams.</p>
        </div>
        <div className="soon-cards">
          {COMING_SOON.map((card) => (
            <article key={card.title} className="brackets">
              <div className="card-top mono">
                <span>{card.code}</span>
                <span className="soon">soon</span>
              </div>
              <h3>{card.title}</h3>
              <p>{card.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section faq" id="faq">
        <div className="section-heading center">
          <span className="eyebrow mono">04 / questions</span>
          <h2>FAQ</h2>
        </div>
        <div className="faq-list">
          {FAQ.map((item) => (
            <details key={item.q}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className="footer">
        <Logo small />
        <p className="muted">
          Pose detection by{' '}
          <a href="https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker">MediaPipe</a>.
          Made for tennis players, mostly after practice.
        </p>
      </footer>
    </>
  )
}
