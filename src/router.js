import { useEffect, useState } from 'react'

// A tiny hash router. App pages live at #/app/<page>/<id>. Plain anchors like
// #faq on the landing page are not routes, so they keep scrolling as usual.
function parse(hash) {
  if (!hash.startsWith('#/')) return { area: 'landing', page: null, id: null }
  const [area, page, id] = hash.slice(2).split('/')
  return { area: area || 'landing', page: page || null, id: id || null }
}

export function useRoute() {
  const [route, setRoute] = useState(() => parse(window.location.hash))
  useEffect(() => {
    const onChange = () => {
      const next = parse(window.location.hash)
      setRoute(next)
      // A new page starts at the top; landing anchors scroll themselves.
      if (next.area !== 'landing') window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

export const appLink = (page, id) => `#/app/${page}${id ? `/${id}` : ''}`
