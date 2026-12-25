import { dayLabel } from '../../src/time.js'
// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { POLL_MS, describeComputePc, formatDuration, formatUtc, validLeaseHours } from '../../src/computePc.js'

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
  assert.equal(d.woken, `${dayLabel("2026-12-05")} 08:00 UTC`)
  assert.equal(d.guard, 'Shadow · v2')
  assert.match(d.deadline.text, /^Would shut down \(shadow mode\) in 22 h, at Sun 6 Dec 08:00 UTC \(24 h limit/)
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
  const d = describeComputePc({ lease: withLease, heartbeat: null }, NOW)   // no current report: the lease line shows
  assert.equal(d.hasLease, true)
  assert.equal(d.leaseText, `Kept on until ${dayLabel("2026-12-06")} 22:00 UTC (36 h left): training`)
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

import { transitionProgress } from '../../src/computePc.js'

test('a report from before a shutdown request no longer counts as on', () => {
  const state = { lease: { ...lease, shutdown_requested_at: '2026-12-05T09:58:00Z' }, ssh_reachable: false,
    heartbeat: hb({ at: '2026-12-05T09:55:00Z' }) }
  const d = describeComputePc(state, NOW)
  assert.equal(d.status, 'off')
  assert.equal(d.deadline, null)
  // a report after the request (for example the next boot) counts again
  state.heartbeat = hb({ at: '2026-12-05T09:59:00Z' })
  assert.equal(describeComputePc(state, NOW).status, 'on')
})

test('progress: fills over the usual time, creeps, finishes, times out', () => {
  const t0 = 0
  assert.equal(transitionProgress('wake', t0, 30000, 'off').pct, 40)
  const late = transitionProgress('wake', t0, 120000, 'off')
  assert.ok(late.pct > 80 && late.pct < 95 && !late.done)
  assert.match(late.text, /^Waking the PC… 2:00 \(usually about a minute\)$/)
  const done = transitionProgress('wake', t0, 45000, 'on')
  assert.deepEqual([done.pct, done.done], [100, true])
  const stuck = transitionProgress('shutdown', t0, 200000, 'on')
  assert.equal(stuck.timedOut, true)
  assert.match(stuck.text, /still looks on/)
  assert.equal(transitionProgress('shutdown', t0, 10000, 'off').done, true)
  assert.equal(transitionProgress('nope', t0, 1, 'on'), null)
})

import { leaseHint } from '../../src/computePc.js'

test('the lease hint says plainly that Keep on does not wake the PC', () => {
  assert.match(leaseHint('off'), /does not turn the PC on: press Wake/)
  assert.match(leaseHint('unknown'), /does not turn the PC on/)
  assert.match(leaseHint('on'), /stays on until it ends/)
})

test('turned off at home: TravelNet saw it go unreachable after the last report', () => {
  const base = { lease, ssh_reachable: false, ssh_polling: true, heartbeat: hb({ at: '2026-12-05T09:55:00Z' }) }
  assert.equal(describeComputePc({ ...base, ssh_changed_at: '2026-12-05T09:57:00Z' }, NOW).status, 'off')
  // unreachable since before the report (for example WSL down while Windows is in use): the report still counts
  assert.equal(describeComputePc({ ...base, ssh_changed_at: '2026-12-05T09:00:00Z' }, NOW).status, 'on')
  // TravelNet not watching (no wake since its last restart): the report counts
  assert.equal(describeComputePc({ ...base, ssh_polling: false, ssh_changed_at: '2026-12-05T09:57:00Z' }, NOW).status, 'on')
})

test('only the deadline that applies is shown', () => {
  const shortLease = { ...lease, lease_until: '2026-12-05T14:00:00Z', lease_reason: 'testing' }
  // the 24 h limit is later than the lease: one line, the limit; no separate lease line
  const d = describeComputePc({ lease: shortLease, heartbeat: hb() }, NOW)
  assert.match(d.deadline.text, /24 h limit after a TravelNet wake/)
  assert.equal(d.leaseText, null)
  assert.equal(d.hasLease, true)            // End lease stays available
  // the lease is later: the one line names it with its reason
  const longLease = { ...lease, lease_until: '2026-12-07T08:00:00Z', lease_reason: 'training run' }
  const d2 = describeComputePc({ lease: longLease, heartbeat: hb({ reason: 'lease', deadline: '2026-12-07T08:00:00Z' }) }, NOW)
  assert.match(d2.deadline.text, /\(lease: training run\)$/)
  assert.equal(d2.leaseText, null)
})

import { shutdownKind, progressStatus } from '../../src/computePc.js'

test('a shutdown no SSH route reached waits for the power guard (2026-12-05)', () => {
  assert.equal(shutdownKind({ status: 'sent', route: 'windows' }), 'shutdown')
  assert.equal(shutdownKind({ status: 'requested', route: null }), 'shutdown_requested')
  assert.equal(shutdownKind({ status: 'shutdown command sent' }), 'shutdown')   // older TravelNet
  // the request alone makes the card say off, but the bar keeps going until the guard reports
  const requested = { lease: { ...lease, shutdown_requested_at: '2026-12-05T09:58:00Z' }, ssh_reachable: false,
    heartbeat: hb({ at: '2026-12-05T09:55:00Z' }) }
  const d = describeComputePc(requested, NOW)
  assert.equal(d.status, 'off')
  assert.equal(progressStatus('shutdown_requested', d), 'on')
  const p = transitionProgress('shutdown_requested', 0, 120000, progressStatus('shutdown_requested', d))
  assert.ok(!p.done && /within 10 min/.test(p.text))
  // the guard's next report says it is turning the PC off (shadow mode, owner's request): off, and the bar finishes
  requested.heartbeat = hb({ at: '2026-12-05T09:59:00Z', action: 'shutdown', reason: 'shutdown_requested', deadline: '2026-12-05T09:58:00Z' })
  const after = describeComputePc(requested, NOW)
  assert.equal(after.status, 'off')
  assert.equal(transitionProgress('shutdown_requested', 0, 240000, progressStatus('shutdown_requested', after)).done, true)
  // too long without the guard acting
  assert.match(transitionProgress('shutdown_requested', 0, 1000000, 'on').text, /Someone may be signed in/)
})

test('a shadow report of an automatic shutdown still means on; a live one means off', () => {
  const past = { deadline: '2026-12-05T09:00:00Z', action: 'shutdown', reason: 'grace' }
  assert.equal(describeComputePc({ lease, heartbeat: hb(past) }, NOW).status, 'on')
  assert.equal(describeComputePc({ lease, heartbeat: hb({ ...past, mode: 'live' }) }, NOW).status, 'off')
})

test('the live port probe: stable and closed after the last report means off, even if the report is fresh', () => {
  const base = { lease, ssh_reachable: false, ssh_polling: false, heartbeat: hb({ at: '2026-12-05T09:55:00Z' }) }
  const closed = (over = {}) => ({ open: false, wsl: false, windows: false, stable: true, changed_at: '2026-12-05T09:58:00Z', ...over })
  assert.equal(describeComputePc({ ...base, probe: closed() }, NOW).status, 'off')
  // closed since before the report: the report still counts (WSL down while Windows is in use is not off)
  assert.equal(describeComputePc({ ...base, probe: closed({ changed_at: '2026-12-05T09:00:00Z' }) }, NOW).status, 'on')
  // one reading is not enough
  assert.equal(describeComputePc({ ...base, probe: closed({ stable: false }) }, NOW).status, 'on')
  // an old TravelNet with no probe behaves as before
  assert.equal(describeComputePc({ ...base }, NOW).status, 'on')
})

test('the live port probe: WSL answering means on with no report and no poll', () => {
  const probe = (over = {}) => ({ open: true, wsl: true, windows: true, stable: true, changed_at: '2026-12-05T09:59:00Z', ...over })
  assert.equal(describeComputePc({ lease, ssh_reachable: false, heartbeat: null, probe: probe() }, NOW).status, 'on')
  // Windows alone answering (WSL down) does not claim the compute service is up
  assert.equal(describeComputePc({ lease, ssh_reachable: false, heartbeat: null, probe: probe({ wsl: false }) }, NOW).status, 'off')
  assert.equal(describeComputePc({ lease, ssh_reachable: false, heartbeat: null, probe: probe({ stable: false }) }, NOW).status, 'off')
})

test('the card refreshes every couple of seconds, a little faster during a wake or shutdown', () => {
  assert.ok(POLL_MS.idle <= 2000 && POLL_MS.transition < POLL_MS.idle)
})
