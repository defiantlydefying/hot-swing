// Prompts and checks for the Gemini features. Files in api/ that start with
// an underscore are not routes; this one is shared by api/ai.js and the tests.
//
// Only numbers go to Gemini, never video, names or any text a visitor typed.
// People are written as placeholders like {A}, which the page swaps for names,
// so the model never sees who anyone is.

export const MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite']

const STYLE = [
  'You write short, upbeat commentary for Hot Swing, an app where a high school tennis team films and compares swings.',
  'Use only the numbers given and never invent stats, events or opinions about anyone.',
  'Refer to people only with the placeholders given, written exactly as shown, for example {A}. Never use he, she, him, her, his or hers for them.',
  'Sound like a lively sports commentator talking to teenagers, not a report: pick the most interesting numbers instead of listing them all, and write units as mph and °/s.',
  'Plain text only: no markdown, emoji, hashtags or quotation marks.',
  'What the stats mean: score is a style score out of 100. Racket speed is the racket head speed at contact in mph (hand speed when the racket could not be followed). Turn is peak body turn speed in degrees per second. Legs is leg drive, how fast the knees straighten, in degrees per second. Path is the swing path at contact in degrees: positive is low to high (topspin), negative is high to low (slice).',
].join(' ')

const MODES = {
  style: { stat: 'score', text: 'style duel: the higher style score wins' },
  speed: { stat: 'speed', text: 'speed duel: the faster racket speed wins' },
  turn: { stat: 'turn', text: 'turn duel: the faster body turn wins' },
}

class BadInput extends Error {}

function num(value, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < min || n > max) throw new BadInput('bad number')
  return Math.round(n)
}

// A stat that may be missing (out of view, not measured): null when absent.
const opt = (value, min, max) => (value === undefined || value === null ? null : num(value, min, max))

const signed = (n) => (n > 0 ? `+${n}` : `${n}`)

function swingStats(s) {
  if (!s || typeof s !== 'object') throw new BadInput('bad swing')
  return {
    score: num(s.score, 0, 100),
    speed: opt(s.speed, 0, 150),
    kind: s.speedKind === 'hand' ? 'hand speed' : 'racket speed',
    turn: opt(s.turn, 0, 3000),
    legs: opt(s.legs, 0, 3000),
    path: opt(s.path, -90, 90),
  }
}

function describe(s) {
  const parts = [`score ${s.score}`]
  if (s.speed !== null) parts.push(`${s.kind} ${s.speed} mph`)
  if (s.turn !== null) parts.push(`turn ${s.turn}°/s`)
  if (s.legs !== null) parts.push(`legs ${s.legs}°/s`)
  if (s.path !== null) parts.push(`path ${signed(s.path)}°`)
  return parts.join(', ')
}

function captionPrompt(d) {
  const s = swingStats(d)
  return {
    tokens: ['{P}'],
    maxWords: 32,
    text: `Write one punchy sentence, under 30 words, captioning today's Hot Swing of the Day by {P}: ${describe(s)}. Mention at most two numbers: the ones that stand out.`,
  }
}

function duelPrompt(d) {
  const mode = MODES[d.mode]
  if (!mode) throw new BadInput('bad mode')
  if (d.you !== 'a' && d.you !== 'b' && d.you !== null && d.you !== undefined) throw new BadInput('bad side')
  const a = swingStats(d.a)
  const b = swingStats(d.b)
  if (a[mode.stat] === null || b[mode.stat] === null) throw new BadInput('no deciding stat')
  const winner = a[mode.stat] === b[mode.stat] ? 'It was a tie.' : `${a[mode.stat] > b[mode.stat] ? '{A}' : '{B}'} won.`
  const reader = d.you ? ` The reader is ${d.you === 'a' ? '{A}' : '{B}'}: call that player "you" instead of using the placeholder.` : ''
  return {
    tokens: ['{A}', '{B}'],
    maxWords: 50,
    text: `Commentate this ${mode.text}. {A}: ${describe(a)}. {B}: ${describe(b)}. ${winner}${reader} In 2 sentences under 45 words, say who won and the one or two stats that made the difference.`,
  }
}

function recapPrompt(d) {
  const week = num(d.week, 1, 53)
  const swings = num(d.swings, 0, 100000)
  const lastWeek = num(d.lastWeek, 0, 100000)
  const lines = [`Team {TEAM}, week ${week}.`, `Swings logged: ${swings} (last week ${lastWeek}).`]
  const tokens = ['{TEAM}']
  if (d.fastestMph !== undefined && d.fastestMph !== null) {
    lines.push(`Fastest racket speed this week: ${num(d.fastestMph, 0, 150)} mph, by {FAST}.`)
    tokens.push('{FAST}')
  }
  if (d.streakWeeks !== undefined && d.streakWeeks !== null) {
    lines.push(`Longest weekly streak: ${num(d.streakWeeks, 0, 520)} weeks in a row, by {STREAK}.`)
    tokens.push('{STREAK}')
  }
  if (d.turnAvg !== undefined && d.turnAvg !== null && d.lastTurnAvg !== undefined && d.lastTurnAvg !== null) {
    lines.push(`Average body turn: ${num(d.turnAvg, 0, 3000)}°/s (last week ${num(d.lastTurnAvg, 0, 3000)}°/s).`)
  }
  return {
    tokens,
    maxWords: 65,
    text: `Write the weekly team recap in 2 or 3 sentences, under 60 words, from these numbers. Celebrate the team and the standouts. ${lines.join(' ')}`,
  }
}

const PROMPTS = { caption: captionPrompt, duel: duelPrompt, recap: recapPrompt }

/** The prompt for one request, or null if the kind or numbers are not valid. */
export function buildPrompt(kind, data) {
  const make = PROMPTS[kind]
  if (!make || !data || typeof data !== 'object') return null
  try {
    return make(data)
  } catch (error) {
    if (error instanceof BadInput) return null
    throw error
  }
}

/** Gemini's reply cleaned up, or null if it breaks the rules. */
export function cleanReply(text, prompt) {
  if (typeof text !== 'string') return null
  let out = text.replace(/\s+/g, ' ').replace(/[*_#`"“”]/g, '').trim()
  if (!out) return null
  const used = out.match(/\{[A-Z]+\}/g) ?? []
  if (used.some((t) => !prompt.tokens.includes(t))) return null
  if (out.replace(/\{[A-Z]+\}/g, '').match(/[{}]/)) return null
  if (out.split(' ').length > prompt.maxWords + 10) return null
  if (!/[.!?]$/.test(out)) out += '.'
  return out
}

/** Asks Gemini, trying each model in turn. Returns the text or null. */
export async function askGemini(prompt, key, { models = MODELS, timeoutMs = 7000 } = {}) {
  for (const model of models) {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: STYLE }] },
          contents: [{ role: 'user', parts: [{ text: prompt.text }] }],
          generationConfig: { temperature: 0.8, maxOutputTokens: 200, thinkingConfig: { thinkingBudget: 0 } },
        }),
      })
      if (!response.ok) continue
      const body = await response.json()
      const reply = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('')
      const clean = cleanReply(reply, prompt)
      if (clean) return clean
    } catch {
      // Timed out or the network failed; try the next model.
    }
  }
  return null
}
