// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { describeBudget } from '../../src/openaiBudget.js'

const good = { configured: true, remaining: 5.8326, starting: 10, spent: 4.1674, since: '2026-11-20', low: false,
  as_of: '2026-12-03T10:00:00Z', stale: false }

test('not configured or missing answer shows nothing', () => {
  assert.equal(describeBudget(null).tone, 'off')
  assert.equal(describeBudget(undefined).tone, 'off')
  assert.equal(describeBudget({ configured: false }).tone, 'off')
})

test('an answer with no figures is an error line, never a crash', () => {
  const d = describeBudget({ configured: true, error: 'HTTP 401' })
  assert.equal(d.tone, 'error')
  assert.match(d.message, /HTTP 401/)
  assert.match(describeBudget({ configured: true }).message, /no data/)
})

test('formats money and the bar fill', () => {
  const d = describeBudget(good)
  assert.deepEqual([d.tone, d.remaining, d.spent, d.starting, d.since], ['ok', '$5.83', '$4.17', '$10.00', '2026-11-20'])
  assert.equal(d.fill, 58.3)
  assert.equal(d.note, null)
  assert.equal(d.asOf, '2026-12-03T10:00:00Z')
})

test('low credit is flagged', () => {
  assert.equal(describeBudget({ ...good, remaining: 1.5, low: true }).tone, 'low')
})

test('negative and over-full values are clamped for the bar and shown with a sign', () => {
  const over = describeBudget({ ...good, remaining: -1.25, spent: 11.25, low: true })
  assert.equal(over.remaining, '-$1.25')
  assert.equal(over.fill, 0)
  assert.equal(describeBudget({ ...good, remaining: 12, starting: 10 }).fill, 100)
  assert.equal(describeBudget({ ...good, starting: 0 }).fill, 0)
})

test('a stale answer keeps the figures and says the refresh failed', () => {
  const d = describeBudget({ ...good, stale: true, error: 'HTTP 429' })
  assert.equal(d.tone, 'ok')
  assert.match(d.note, /HTTP 429/)
  assert.match(d.note, /2026-12-03T10:00:00Z/)
})

test('parseAmount takes dollars and cents only', async () => {
  const { parseAmount } = await import('../../src/openaiBudget.js')
  assert.equal(parseAmount(' $12.50 '), 12.5)
  assert.equal(parseAmount('0'), 0)
  for (const bad of ['', '-1', '1e3', '12.345', 'ten', '10001']) assert.equal(parseAmount(bad), null, bad)
})
