import { askGemini, buildPrompt } from './_ai.js'

// GET /api/ai?kind=caption|duel|recap&d=<JSON of numbers>
// Returns { text } written by Gemini. The key is read here on the server and
// never reaches the browser. Requests are GETs so the same numbers can be
// served from Vercel's cache instead of asking Gemini again.

const MAX_QUERY = 1000
const PER_MINUTE = 20
const recent = new Map()

function tooMany(ip, now) {
  const entry = recent.get(ip)
  if (!entry || now - entry.start > 60000) {
    recent.set(ip, { start: now, count: 1 })
    if (recent.size > 5000) recent.clear()
    return false
  }
  entry.count += 1
  return entry.count > PER_MINUTE
}

function reply(status, body, cache = 'no-store') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': cache },
  })
}

export async function GET(request) {
  const key = process.env.GEMINI_API_KEY
  if (!key) return reply(503, { error: 'AI is not set up' })

  const url = new URL(request.url)
  if (url.search.length > MAX_QUERY) return reply(400, { error: 'Request too long' })
  let data
  try {
    data = JSON.parse(url.searchParams.get('d') ?? '')
  } catch {
    return reply(400, { error: 'Bad data' })
  }
  const prompt = buildPrompt(url.searchParams.get('kind'), data)
  if (!prompt) return reply(400, { error: 'Bad data' })

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
  if (tooMany(ip, Date.now())) return reply(429, { error: 'Too many requests' })

  const text = await askGemini(prompt, key)
  if (!text) return reply(502, { error: 'AI is unavailable right now' })
  // Same numbers, same text: let the CDN keep it for a week.
  return reply(200, { text }, 'public, max-age=86400, s-maxage=604800')
}
