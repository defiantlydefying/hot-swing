import { useEffect, useState } from 'react'

// The hackathon entry point is Analyze. About keeps its existing section
// anchors so old links such as #faq continue to work.
export function parseRoute(hash) {
  if (!hash || hash === '#' || hash === '#/') return { area: 'app', page: 'analyze', id: null }
  if (!hash.startsWith('#/')) return { area: 'landing', page: null, id: null }
  const [area, page, id] = hash.slice(2).split('/')
  if (area === 'about') return { area: 'landing', page: null, id: null }
  if (area !== 'app') return { area: 'app', page: 'analyze', id: null }
  return { area: 'app', page: page || 'analyze', id: id || null }
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash))
  useEffect(() => {
    const onChange = () => {
      const next = parseRoute(window.location.hash)
      setRoute(next)
      // A new page starts at the top; landing anchors scroll themselves.
      if (next.area !== 'landing' || window.location.hash === '#/about') window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

export const appLink = (page, id) => `#/app/${page}${id ? `/${id}` : ''}`
