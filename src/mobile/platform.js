import { Capacitor, CapacitorHttp } from '@capacitor/core'

export const isNative = () => Capacitor.isNativePlatform()

// The native package contains static assets, not Vercel server functions.
// Only public numeric stats go to the deployed API; never put a Gemini key here.
export function nativeApiOrigin() {
  return (import.meta.env?.VITE_API_ORIGIN || 'https://hot-swing.vercel.app').replace(/\/$/, '')
}

export async function requestAi(path, { http = CapacitorHttp } = {}) {
  if (isNative()) {
    const result = await http.get({
      url: `${nativeApiOrigin()}${path}`, connectTimeout: 15000, readTimeout: 15000,
      responseType: 'json',
    })
    return result.status >= 200 && result.status < 300 ? result.data : null
  }
  const result = await fetch(path, { signal: AbortSignal.timeout(15000) })
  return result.ok ? result.json() : null
}
