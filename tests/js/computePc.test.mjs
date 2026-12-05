// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { describeComputePc, formatDuration, formatUtc, validLeaseHours } from '../../src/computePc.js'

const NOW = Date.parse('2026-12-05T10:00:00Z')
const lease = { woken_at: '2026-12-05T08:00:00Z', lease_until: null, lease_reason: null, lease_max_hours: 168 }
const hb = (over = {}) => ({ at: '2026-12-05T09:55:00Z', mode: 'shadow', guard_version: '2', situation: 'wake',
  reason: 'hard_limit', deadline: '2026-12-06T08:00:00Z', ...over })

test('loading and unknown states', () => {
  assert.equal(describeComputePc(null).status, 'loading')
  const d = describeComputePc({ error: 'TravelNet unavailable', heartbeat: null }, NOW)
  assert.equal(d.status, 'unknown')
  assert.equal(d.error, 'TravelNet unavailable')
})

test('a fresh report means on, with the shadow deadline and its reason', () => {
  const d = describeComputePc({ lease, ssh_reachable: false, heartbeat: hb() }, NOW)
  assert.equal(d.statusText, 'On')
  assert.equal(d.woken, '2026-12-05 08:00 UTC')
  assert.equal(d.guard, 'Shadow · v2')
  assert.match(d.deadline.text, /^Would shut down \(shadow mode\) in 22 h, at 2026-12-06 08:00 UTC \(24 h limit/)
  assert.equal(d.canWake, false)
  assert.equal(d.canShutdown, true)
})

test('live mode within the hour is a warning', () => {
  const d = describeComputePc({ lease, heartbeat: hb({ mode: 'live', deadline: '2026-12-05T10:30:00Z', reason: 'lease' }) }, NOW)
  assert.equal(d.deadline.tone, 'warn')
  assert.match(d.deadline.text, /^Shuts down in 30 min/)
})

test('an old report means off and says how old', () => {
  const d = describeComputePc({ lease, ssh_reachable: false, heartbeat: hb({ at: '2026-12-05T07:00:00Z' }) }, NOW)
  assert.equal(d.status, 'off')
  assert.equal(d.deadline, null)
  assert.match(d.guard, /last report 3 h ago$/)
  assert.equal(d.canWake, true)
  assert.equal(d.canShutdown, false)
})

test('ssh reachable without a report is on', () => {
  assert.equal(describeComputePc({ lease, ssh_reachable: true, heartbeat: null }, NOW).status, 'on')
})

test('a person signed in means no automatic shutdown', () => {
  const d = describeComputePc({ lease, heartbeat: hb({ situation: 'person_signed_in', deadline: null }) }, NOW)
  assert.match(d.deadline.text, /someone is signed in/)
})

test('lease text and end-lease availability', () => {
  const withLease = { ...lease, lease_until: '2026-12-06T22:00:00Z', lease_reason: 'training' }
  const d = describeComputePc({ lease: withLease, heartbeat: null }, NOW)
  assert.equal(d.hasLease, true)
  assert.equal(d.leaseText, 'Kept on until 2026-12-06 22:00 UTC (36 h left): training')
  assert.equal(describeComputePc({ lease: { ...lease, lease_until: '2026-12-05T09:00:00Z' } }, NOW).hasLease, false)
})

test('helpers', () => {
  assert.equal(formatDuration(45 * 60000), '45 min')
  assert.equal(formatDuration(90 * 60000), '1 h 30 min')
  assert.equal(formatDuration(50 * 3600000), '2 d 2 h')
  assert.equal(formatUtc(null), '—')
  assert.ok(validLeaseHours('4') && validLeaseHours(168))
  assert.ok(!validLeaseHours('0') && !validLeaseHours('169') && !validLeaseHours('x'))
})
