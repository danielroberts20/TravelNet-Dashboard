import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ageMs, agoLabel, daysUntil, freshness, money, sparkPoints, previewLabel, hintText, STATUS,
  gapVariant, minutesLabel, hoursLabel, humanize, signedLinePoints,
} from '../../src/hubStatus.js'

const NOW = Date.parse('2026-12-18T12:00:00Z')
const iso = (hoursAgo) => new Date(NOW - hoursAgo * 3600 * 1000).toISOString()

test('ago and freshness', () => {
  assert.equal(agoLabel(iso(0.5), NOW), '30m ago')
  assert.equal(agoLabel(iso(5), NOW), '5h ago')
  assert.equal(agoLabel(iso(60), NOW), '2d ago')
  assert.equal(agoLabel(null, NOW), 'never')
  assert.equal(ageMs('not a date', NOW), null)
  assert.equal(freshness(iso(1), 6, 24, NOW), STATUS.OK)
  assert.equal(freshness(iso(7), 6, 24, NOW), STATUS.WARN)
  assert.equal(freshness(iso(30), 6, 24, NOW), STATUS.BAD)
  assert.equal(freshness(undefined, 6, 24, NOW), STATUS.UNKNOWN)
  assert.equal(daysUntil('2026-12-28T12:00:00Z', NOW), 10)
  assert.equal(daysUntil(null, NOW), null)
})

test('money, sparkline and labels', () => {
  assert.equal(money(1234.5), '£1,234.50')
  assert.equal(money(-3), '-£3.00')
  assert.equal(money(-3.4, 'AUD'), '-3.40 AUD')
  assert.equal(money('x'), '—')
  assert.equal(sparkPoints([]), '')
  assert.equal(sparkPoints([5]).split(' ').length, 1)
  assert.equal(sparkPoints([1, 2, 3]).split(' ').length, 3)
  assert.equal(previewLabel({ matches: 1, unique: 0, already_named: 0 }), '1 row match')
  assert.equal(previewLabel({ matches: 14, unique: 1, already_named: 2 }), '14 rows match (1 flagged as an unusual amount, 2 already named)')
  assert.equal(previewLabel(null), '')
})

test('category hint text', () => {
  const base = { category: 'Shopping', sub_category: 'General' }
  assert.equal(hintText(base), null)
  assert.equal(hintText({ ...base, hint: { suggestion: null, unique: false } }), null)
  assert.match(hintText({ ...base, hint: { unique: true } }), /never for an amount like this/)
  const s = { category: 'Food & Dining', sub_category: 'Bar', count: 3, of: 3, example: { merchant: 'VELUDO', amount: -24, currency: 'AUD' } }
  assert.equal(hintText({ ...base, hint: { suggestion: s, unique: false } }),
    '3 similar transactions (e.g. VELUDO (-24 AUD)) were previously categorised as Food & Dining / Bar. Use the same?')
  assert.match(hintText({ ...base, hint: { suggestion: { ...s, count: 1 }, unique: false } }), /^VELUDO \(-24 AUD\) was previously/)
  assert.equal(hintText({ ...base, hint: { suggestion: { ...s, category: 'Shopping', sub_category: 'General' }, unique: false } }), null)
})

test('gap badge colours and duration labels', () => {
  assert.equal(gapVariant('In flight'), 'blue')
  assert.equal(gapVariant('Unknown'), 'yellow')
  assert.equal(gapVariant('Phone off'), 'dim')
  assert.equal(minutesLabel(45), '45m')
  assert.equal(minutesLabel(200), '3h 20m')
  assert.equal(minutesLabel(120), '2h')
  assert.equal(minutesLabel(null), '—')
})

test('hour and word labels', () => {
  assert.equal(hoursLabel(6.17), '6h 10m')
  assert.equal(hoursLabel(8), '8h')
  assert.equal(hoursLabel(0.5), '30m')
  assert.equal(hoursLabel(null), '—')
  assert.equal(humanize('slightly_pleasant'), 'Slightly pleasant')
})

test('signed line points fill the box for negative values', () => {
  assert.equal(signedLinePoints([], 100, 20), '')
  const pts = signedLinePoints([-1, 0, 1], 100, 20).split(' ')
  assert.equal(pts[0], '0.0,18.0')
  assert.equal(pts[2], '100.0,2.0')
  assert.equal(signedLinePoints([0.3], 100, 20), '0.0,18.0')
})
