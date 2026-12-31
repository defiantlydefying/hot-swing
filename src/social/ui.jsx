import { STROKES } from './duels'
import { tierFor } from './elo'

// Small building blocks shared by the social pages.

export function Avatar({ player, size = 40, ring = false }) {
  if (!player) return null
  const h = player.hue
  return (
    <span
      className={`avatar ${ring ? 'ring' : ''}`}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
          '--avatar-hue': h,
          background: `var(--avatar-background, linear-gradient(135deg, hsl(${h} 70% 72%), hsl(${h + 40} 55% 48%)))`,
      }}
      aria-hidden="true"
    >
      {player.initials}
    </span>
  )
}

export function TierBadge({ elo, showElo = true }) {
  const tier = tierFor(elo)
  return (
    <span className={`tier tier-${tier.index}`}>
      <span className="tier-gem" aria-hidden="true" />
      {tier.name}
      {showElo && <span className="tier-elo">{elo}</span>}
    </span>
  )
}

// Example swing poses, in a 300 × 340 box: [x, y] per joint, plus the
// wrist's path through the swing.
const POSES = {
  loadup: {
    joints: {
      head: [160, 62], ls: [138, 98], rs: [178, 100], le: [190, 120], re: [118, 124], lw: [204, 108],
      rw: [90, 150], lh: [146, 174], rh: [170, 176], lk: [128, 238], rk: [192, 232], la: [112, 300], ra: [210, 298],
    },
    trail: 'M160 150 C 140 162, 112 162, 90 150',
  },
  contact: {
    joints: {
      head: [145, 60], ls: [128, 98], rs: [168, 96], le: [114, 130], re: [200, 128], lw: [128, 152],
      rw: [236, 150], lh: [138, 172], rh: [164, 172], lk: [116, 236], rk: [182, 230], la: [96, 300], ra: [204, 298],
    },
    trail: 'M64 196 C 104 226, 170 198, 236 150',
  },
  finish: {
    joints: {
      head: [150, 58], ls: [130, 96], rs: [170, 92], le: [110, 126], re: [206, 82], lw: [124, 152],
      rw: [214, 58], lh: [138, 170], rh: [164, 172], lk: [118, 234], rk: [178, 228], la: [100, 300], ra: [196, 298],
    },
    trail: 'M58 214 C 92 236, 140 222, 176 178 S 222 92, 214 58',
  },
}
const BONES = [
  ['ls', 'rs'], ['ls', 'le'], ['le', 'lw'], ['rs', 're'], ['re', 'rw'], ['ls', 'lh'], ['rs', 'rh'],
  ['lh', 'rh'], ['lh', 'lk'], ['lk', 'la'], ['rh', 'rk'], ['rk', 'ra'],
]
// MediaPipe landmark numbers for each joint above.
const LANDMARK = { head: 0, ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28 }

// Fit real landmarks (x, y from 0 to 1) and a wrist trail into the 300 × 340 box.
function poseFromLandmarks({ landmarks, trail = [], aspect = 1 }) {
  const points = Object.fromEntries(
    Object.entries(LANDMARK).map(([key, i]) => [key, [landmarks[i].x * aspect, landmarks[i].y]]),
  )
  const all = [...Object.values(points), ...trail.map((p) => [p.x * aspect, p.y])]
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const scale = Math.min(240 / (Math.max(...xs) - minX || 1), 290 / (Math.max(...ys) - minY || 1))
  const offX = 150 - ((Math.max(...xs) - minX) * scale) / 2
  const fit = ([x, y]) => [offX + (x - minX) * scale, 25 + (y - minY) * scale]
  const joints = Object.fromEntries(Object.entries(points).map(([k, p]) => [k, fit(p)]))
  const path = trail.length > 1
    ? trail.map((p, i) => `${i ? 'L' : 'M'}${fit([p.x * aspect, p.y]).map((v) => v.toFixed(1)).join(' ')}`).join(' ')
    : ''
  return { joints, trail: path }
}

// A stick-figure thumbnail of a swing, drawn like the replay overlay.
// pose is a preset name ('loadup', 'contact', 'finish') or
// { landmarks, trail, aspect } from a real analysis.
export function PoseThumb({ pose = 'contact', className = '' }) {
  const shape = typeof pose === 'string' ? POSES[pose] ?? POSES.contact : poseFromLandmarks(pose)
  const j = shape.joints
  const gradient = `trail-${typeof pose === 'string' ? pose : 'real'}`
  return (
    <svg className={`pose-thumb ${className}`} viewBox="0 0 300 340" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#8fbdb7" stopOpacity="0" />
          <stop offset="0.6" stopColor="#8fbdb7" />
          <stop offset="1" stopColor="#c8f560" />
        </linearGradient>
      </defs>
      <line className="pt-court" x1="0" y1="318" x2="300" y2="318" />
      {shape.trail && <path className="pt-glow" d={shape.trail} />}
      {shape.trail && <path className="pt-trail" d={shape.trail} stroke={`url(#${gradient})`} />}
      {BONES.map(([a, b]) => (
        <line key={a + b} className="pt-bone" x1={j[a][0]} y1={j[a][1]} x2={j[b][0]} y2={j[b][1]} />
      ))}
      <circle className="pt-head" cx={j.head[0]} cy={j.head[1] - 4} r="14" />
      {Object.entries(j)
        .filter(([k]) => k !== 'head')
        .map(([k, [x, y]]) => (
          <circle key={k} className="pt-joint" cx={x} cy={y} r="4" />
        ))}
    </svg>
  )
}

// A box for text written by the AI features. ai: false for the text shown
// while Gemini is loading or unavailable, so it isn't labeled as AI.
export function AiNote({ label = 'AI recap', ai = true, children }) {
  return (
    <div className="ai-note">
      <span className="ai-label">
        {ai && <Icon name="spark" size={13} />} {label}
      </span>
      <p>{children}</p>
    </div>
  )
}

export function Stat({ label, value, unit = '' }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">
        {value ?? '–'}
        {value !== null && value !== undefined && unit && <small>{unit}</small>}
      </span>
    </div>
  )
}

const ICONS = {
  feed: 'M4 5h16M4 12h16M4 19h10',
  duel: 'M5 19 19 5M14 5h5v5M19 19 5 5M5 10V5h5',
  analyze: 'M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4m4-4h2l2-4 2 8 2-4',
  ranks: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4m10-4h3a3 3 0 0 1-3 4',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0',
  spark: 'M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18M6 18l2.5-2.5m7-7L18 6',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
  comment: 'M4 5h16v11H9l-5 4V5Z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
  plus: 'M12 5v14M5 12h14',
  play: 'M8 5.5v13l10.5-6.5L8 5.5Z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2Zm4 4h4',
  back: 'M15 5l-7 7 7 7',
  chevron: 'm6 9 6 6 6-6',
  tennis: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM5 6c5 2 5 10 0 12M19 6c-5 2-5 10 0 12',
  flame: 'M13 3c1 5-3 5-2 9 2-1 3-3 3-4 4 3 5 6 4 9a6.5 6.5 0 0 1-12-1C5 11 9 8 13 3Zm-1 11c-3 3-3 6 0 7 3-1 3-4 0-7Z',
  'leg-drive': 'm9 4 5 5-3 5 5 4h4v3h-5l-8-5a3 3 0 0 1-1-4l3-5M4 7V3m-2 2 2-2 2 2',
  streak: 'M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Zm3 10 3 3 5-6',
}

export function Icon({ name, size = 20 }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  )
}

// A duel task as numbered stroke chips. done: which steps are done (optional).
export function TaskChips({ task, done = null, small = false }) {
  return (
    <ol className={`task-chips ${small ? 'small' : ''}`} aria-label="Duel task">
      {task.map((key, i) => (
        <li key={i} className={`task-chip mono ${done?.[i] ? 'done' : ''}`}>
          <span className="task-step">{i + 1}</span> {STROKES[key] ?? key}
          {done?.[i] && <span className="sr-only"> (done)</span>}
        </li>
      ))}
    </ol>
  )
}
