import { useEffect, useRef, useState } from 'react'
import { CONTACT_T, project, swingPose } from './swingModel'

// One loop of the modeled swing takes this long. Slower than real life, so
// the turn and leg drive are easy to see.
const LOOP_SECONDS = 2.2
const BONES = [
  ['shL', 'shR'], ['shR', 'elbow'], ['elbow', 'hand'], ['shL', 'hipL'], ['shR', 'hipR'], ['hipL', 'hipR'],
  ['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['hipR', 'kneeR'], ['kneeR', 'ankleR'],
]
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** A looping stick-figure replay of a modeled swing (see swingModel.js). */
export default function SwingFigure({ params, label }) {
  const [t, setT] = useState(CONTACT_T)
  const start = useRef(null)
  useEffect(() => {
    // With reduced motion, hold still at contact.
    if (reducedMotion()) return
    let id
    const step = (now) => {
      start.current ??= now
      setT((((now - start.current) / 1000) % LOOP_SECONDS) / LOOP_SECONDS)
      id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [])

  const pose = swingPose(params, t)
  // Meters to the 300 x 340 picture, feet on the court line.
  const to = (joint) => {
    const [x, y] = project(joint)
    return [150 + x * 150, 318 - y * 150]
  }
  const j = Object.fromEntries(Object.entries(pose).map(([k, v]) => [k, to(v)]))
  // The hand's path over the whole forward swing, as a faint trail.
  const trail = Array.from({ length: 24 }, (_, i) => to(swingPose(params, 0.32 + (0.4 * i) / 23).hand))
  return (
    <svg className="pose-thumb swing-figure" viewBox="0 0 300 340" role="img" aria-label={label}>
      <line className="pt-court" x1="0" y1="318" x2="300" y2="318" />
      <path className="pt-trail" d={`M${trail.map((p) => p.join(' ')).join(' L')}`} stroke="#8fbdb7" opacity="0.5" />
      <line className="sf-racket" x1={j.hand[0]} y1={j.hand[1]} x2={j.tip[0]} y2={j.tip[1]} />
      <circle className="sf-racket-head" cx={j.tip[0]} cy={j.tip[1]} r="9" />
      {BONES.map(([a, b]) => (
        <line key={a + b} className="pt-bone" x1={j[a][0]} y1={j[a][1]} x2={j[b][0]} y2={j[b][1]} />
      ))}
      <circle className="pt-head" cx={j.head[0]} cy={j.head[1]} r="14" />
      {['shL', 'shR', 'elbow', 'hand', 'hipL', 'hipR', 'kneeL', 'kneeR'].map((k) => (
        <circle key={k} className="pt-joint" cx={j[k][0]} cy={j[k][1]} r="4" />
      ))}
    </svg>
  )
}
