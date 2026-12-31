import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseRoute } from '../src/router.js'

test('fresh website visits and root links open Analyze', () => {
  for (const hash of ['', '#', '#/', '#/app']) {
    assert.deepEqual(parseRoute(hash), { area: 'app', page: 'analyze', id: null })
  }
})

test('About and existing information section anchors remain accessible', () => {
  for (const hash of ['#/about', '#how', '#team', '#faq', '#top', '#studio']) {
    assert.equal(parseRoute(hash).area, 'landing')
  }
})

test('team pages and duel entry deep links retain their destination', () => {
  assert.deepEqual(parseRoute('#/app/feed'), { area: 'app', page: 'feed', id: null })
  assert.deepEqual(parseRoute('#/app/analyze/d1'), { area: 'app', page: 'analyze', id: 'd1' })
  assert.deepEqual(parseRoute('#/app/profile/maya'), { area: 'app', page: 'profile', id: 'maya' })
})

test('unknown routes return to Analyze', () => {
  assert.deepEqual(parseRoute('#/missing'), { area: 'app', page: 'analyze', id: null })
})
