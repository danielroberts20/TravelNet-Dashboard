// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseStored, isDateOnly, prepareTransitions, zoneAt, zoneLabel, offsetLabel, formatParts, formatTime,
  relabelLogLine, deviceNote, validMode, formatRange,
} from '../../src/time.js'

// An invented trip: Los Angeles from August, Melbourne from November.
const T = prepareTransitions([
  { from: '2026-11-02T03:00:00Z', tz: 'Australia/Melbourne' },
  { from: '2026-08-01T00:00:00Z', tz: 'America/Los_Angeles' },
  { from: 'not a time', tz: 'Europe/London' },
  { from: '2026-09-01T00:00:00Z', tz: 'Not/AZone' },
])

test('parseStored reads every stored shape as UTC and never invents an instant for a date', () => {
  const want = Date.parse('2026-12-06T05:00:00Z')
  for (const v of ['2026-12-06T05:00:00Z', '2026-12-06T05:00:00+00:00', '2026-12-06 05:00:00',
                   '2026-12-06T05:00:00', '2026-12-06 05:00', '2026-12-06 05:00:00,000', want / 1000, want])
    assert.equal(parseStored(v), want, String(v))
  assert.equal(parseStored('2026-12-06 05:00:00,125'), want + 125)
  assert.equal(parseStored('2026-12-06'), null)
  assert.ok(isDateOnly('2026-12-06') && !isDateOnly('2026-12-06 05:00'))
  for (const v of [null, undefined, '', 'soon', NaN, {}]) assert.equal(parseStored(v), null)
})

test('prepareTransitions sorts and drops bad rows; zoneAt follows the latest transition (TravelNet tz_at)', () => {
  assert.deepEqual(T.map(t => t.tz), ['America/Los_Angeles', 'Australia/Melbourne'])
  assert.equal(zoneAt(T, Date.parse('2026-07-01T00:00:00Z')), 'America/Los_Angeles')   // before the first: the first
  assert.equal(zoneAt(T, Date.parse('2026-11-02T02:59:59Z')), 'America/Los_Angeles')
  assert.equal(zoneAt(T, Date.parse('2026-11-02T03:00:00Z')), 'Australia/Melbourne')   // on the boundary: the new one
  assert.equal(zoneAt([], 0), 'UTC')
})

test('labels: abbreviations where browsers have one, the offset otherwise', () => {
  const summer = Date.parse('2026-08-15T12:00:00Z'), winter = Date.parse('2026-12-15T12:00:00Z')
  assert.equal(zoneLabel('America/Los_Angeles', summer), 'PDT')
  assert.equal(zoneLabel('Australia/Melbourne', winter), 'AEDT')
  assert.equal(zoneLabel('Europe/London', summer), 'BST')
  assert.equal(zoneLabel('Europe/London', winter), 'GMT')
  assert.equal(zoneLabel('Pacific/Auckland', winter), 'NZDT')
  assert.equal(zoneLabel('Asia/Kolkata', winter), 'IST')
  assert.equal(zoneLabel('Asia/Tokyo', winter), 'UTC+9')
  assert.equal(zoneLabel('Etc/GMT-2', winter), 'UTC+2')
  assert.equal(zoneLabel('UTC', winter), 'UTC')
  assert.equal(offsetLabel(330), 'UTC+5:30')
  assert.equal(offsetLabel(-210), 'UTC-3:30')
})

test('a past event shows in the zone in force then, in all three modes', () => {
  const v = '2026-08-15T19:05:00Z'   // 12:05 in Los Angeles
  assert.equal(formatTime(v, 'local', T), '2026-08-15 12:05 PDT')
  assert.equal(formatTime(v, 'utc', T), '2026-08-15 19:05 UTC')
  assert.equal(formatTime(v, 'both', T), '2026-08-15 12:05 PDT · 19:05 UTC')
  const p = formatParts(v, 'local', T)
  assert.equal(p.title, '2026-08-15 19:05 UTC')
  assert.equal(formatParts(v, 'utc', T).title, '2026-08-15 12:05 PDT')
})

test('"both" keeps the UTC date when it is a different day; seconds on request; dateless', () => {
  const v = '2026-12-06T03:05:00Z'   // 14:05 in Melbourne
  assert.equal(formatTime(v, 'both', T), '2026-12-06 14:05 AEDT · 03:05 UTC')
  assert.equal(formatTime('2026-12-06T20:00:00Z', 'both', T), '2026-12-07 07:00 AEDT · 2026-12-06 20:00 UTC')
  assert.equal(formatTime(v, 'local', T, { precision: 'second' }), '2026-12-06 14:05:00 AEDT')
  assert.equal(formatTime(v, 'both', T, { dateless: true }), '14:05 AEDT · 03:05 UTC')
})

test('a UTC trip zone shows once; dates and junk pass through unchanged; an unknown mode is local', () => {
  const U = prepareTransitions([{ from: '2026-01-01T00:00:00Z', tz: 'Etc/UTC' }])
  assert.equal(formatTime('2026-12-06T03:05:00Z', 'both', U), '2026-12-06 03:05 UTC')
  assert.equal(formatTime('2026-12-06', 'both', T), '2026-12-06')
  assert.equal(formatTime('whenever', 'local', T), 'whenever')
  assert.equal(formatTime(null, 'local', T), '—')
  assert.equal(validMode('nonsense'), 'local')
  assert.equal(formatTime('2026-12-06T03:05:00Z', 'nonsense', T), '2026-12-06 14:05 AEDT')
})

test('log lines: the leading UTC stamp is relabelled, the rest is kept', () => {
  const line = '2026-12-06 05:32:27,125 | INFO | uploads | saved'
  assert.equal(relabelLogLine(line, 'local', T), '2026-12-06 16:32:27 AEDT | INFO | uploads | saved')
  assert.equal(relabelLogLine(line, 'utc', T), '2026-12-06 05:32:27 UTC | INFO | uploads | saved')
  assert.equal(relabelLogLine('Traceback (most recent call last):', 'local', T), 'Traceback (most recent call last):')
})

test('the device note appears only when the device clock differs from trip time now', () => {
  const now = Date.parse('2026-12-06T05:00:00Z')
  assert.equal(deviceNote(T, now, 'Australia/Melbourne'), null)
  assert.equal(deviceNote(T, now, 'Australia/Hobart'), null)   // same offset, same clock
  assert.equal(deviceNote(T, now, 'Europe/London'), 'Trip time AEDT (this device: GMT)')
  assert.equal(deviceNote([], now, 'Europe/London'), null)
})

test('a known zone (a place, a journal day) wins over the transitions', () => {
  const v = '2026-12-06T03:05:00Z'
  assert.equal(formatTime(v, 'local', T, { tz: 'Pacific/Auckland' }), '2026-12-06 16:05 NZDT')
  assert.equal(formatTime(v, 'both', T, { tz: 'Pacific/Auckland', dateless: true }), '16:05 NZDT · 03:05 UTC')
  assert.equal(formatTime(v, 'local', T, { tz: 'Not/AZone' }), '2026-12-06 14:05 AEDT')
})

test('ranges: the end drops its date on the same local day; ongoing; UTC days count in UTC mode', () => {
  const a = '2026-12-06T01:00:00Z', b = '2026-12-06T05:30:00Z'     // 12:00 and 16:30 in Melbourne
  assert.equal(formatRange(a, b, 'local', T), '2026-12-06 12:00 AEDT → 16:30 AEDT')
  assert.equal(formatRange(a, null, 'local', T, { ongoing: true }), '2026-12-06 12:00 AEDT → Ongoing')
  assert.equal(formatRange(a, '2026-12-06T14:00:00Z', 'local', T), '2026-12-06 12:00 AEDT → 2026-12-07 01:00 AEDT')
  assert.equal(formatRange('2026-12-05T23:00:00Z', b, 'utc', T), '2026-12-05 23:00 UTC → 2026-12-06 05:30 UTC')
  assert.equal(formatRange(null, b, 'local', T), '—')
})
