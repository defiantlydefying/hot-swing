import { useEffect, useState } from 'react'

// Texts written by Gemini through /api/ai. Only numbers are sent; people come
// back as placeholders like {A}, which are filled in with names here. Each
// text is kept on this device so it is only asked for once.

const CACHE_PREFIX = 'hot-swing:ai:'
const TIMEOUT_MS = 15000
const pending = new Map()

function cached(id) {
  try {
    return localStorage.getItem(CACHE_PREFIX + id)
  } catch {
    return null
  }
}

function remember(id, text) {
  try {
    localStorage.setItem(CACHE_PREFIX + id, text)
  } catch {
    // Storage full or blocked; the text still shows this time.
  }
}

/** Asks for a text. Resolves to the raw text with placeholders, or null. */
export function fetchAiText(kind, data) {
  const query = JSON.stringify(data)
  const id = `${kind}:${query}`
  const saved = cached(id)
  if (saved) return Promise.resolve(saved)
  if (!pending.has(id)) {
    const request = fetch(`/api/ai?kind=${encodeURIComponent(kind)}&d=${encodeURIComponent(query)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        const text = typeof body?.text === 'string' ? body.text : null
        if (text) remember(id, text)
        return text
      })
      // Offline, no AI set up (plain `npm run dev`), or Gemini is busy.
      .catch(() => null)
      .finally(() => pending.delete(id))
    pending.set(id, request)
  }
  return pending.get(id)
}

/** Swaps placeholders like {A} for names. "you" is capitalized at the start. */
export function fillNames(text, names) {
  const out = text.replace(/\{([A-Z]+)\}/g, (match, token) => names[token] ?? match)
  return out.charAt(0).toUpperCase() + out.slice(1)
}

/**
 * A Gemini text for these numbers, with names filled in, or null while it
 * loads or if AI is unavailable (show the fallback text then).
 */
export function useAiText(kind, data, names) {
  const query = data ? JSON.stringify(data) : null
  const [result, setResult] = useState({ query: null, text: null })
  useEffect(() => {
    if (!query) return undefined
    let live = true
    fetchAiText(kind, JSON.parse(query)).then((text) => {
      if (live) setResult({ query, text })
    })
    return () => {
      live = false
    }
  }, [kind, query])
  if (!query || result.query !== query || !result.text) return null
  return fillNames(result.text, names)
}
