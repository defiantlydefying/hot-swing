import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Capacitor } from '@capacitor/core'
import { nativeApiOrigin, requestAi } from '../src/mobile/platform.js'

test('website AI requests remain on the website origin', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => false)
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, '/api/ai?kind=caption')
    return Response.json({ text: 'Nice swing.' })
  })
  assert.deepEqual(await requestAi('/api/ai?kind=caption'), { text: 'Nice swing.' })
})

test('native AI requests use the hosted API through the native HTTP bridge', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => true)
  const http = { get: async (options) => {
    assert.equal(options.url, `${nativeApiOrigin()}/api/ai?kind=caption`)
    assert.equal(options.readTimeout, 15000)
    return { status: 200, data: { text: 'Nice turn.' } }
  } }
  assert.deepEqual(await requestAi('/api/ai?kind=caption', { http }), { text: 'Nice turn.' })
})

test('an unavailable native API returns the existing commentary fallback', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => true)
  const http = { get: async () => ({ status: 503, data: { error: 'Offline' } }) }
  assert.equal(await requestAi('/api/ai?kind=caption', { http }), null)
})
