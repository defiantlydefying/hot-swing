import assert from 'node:assert/strict'
import { test } from 'node:test'
import { duelResult, expectedScore, rateDuel, tierFor } from '../src/social/elo.js'

test('equal ratings split 16 points either way', () => {
  assert.equal(expectedScore(1200, 1200), 0.5)
  assert.deepEqual(rateDuel(1200, 1200, 1), { a: 1216, b: 1184, deltaA: 16, deltaB: -16 })
})

test('an upset pays more than a expected win', () => {
  const upset = rateDuel(1000, 1400, 1).deltaA
  const expected = rateDuel(1400, 1000, 1).deltaA
  assert.ok(upset > 25 && expected < 5, `${upset} vs ${expected}`)
})

test('a tie moves ratings toward each other', () => {
  const { deltaA, deltaB } = rateDuel(1000, 1400, 0.5)
  assert.ok(deltaA > 0)
  assert.equal(deltaA + deltaB, 0)
})

test('the higher style score wins, equal scores tie', () => {
  assert.equal(duelResult(80, 70), 1)
  assert.equal(duelResult(70, 80), 0)
  assert.equal(duelResult(75, 75), 0.5)
})

test('tiers and progress toward the next', () => {
  assert.equal(tierFor(950).name, 'Rookie')
  const topspin = tierFor(1300)
  assert.equal(topspin.name, 'Topspin')
  assert.equal(topspin.next.name, 'Ace')
  assert.equal(topspin.progress, 0.5)
  assert.equal(tierFor(1800).progress, 1)
})
