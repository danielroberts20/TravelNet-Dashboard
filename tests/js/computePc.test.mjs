// Run with:  node --test tests/js/
// What the card says is written by the server (tests/test_system_pages.py); this is the bar and the clock.
import test from 'node:test'
import assert from 'node:assert/strict'
import { POLL_MS, progressStatus, shutdownKind, transitionProgress, validLeaseHours } from '../../src/computePc.js'

const WAKE = { target: 'on', expected_s: 60, limit_s: 300, label: 'Waking the PC', usual: 'usually about a minute', late: 'Still off after {clock}.' }
const DOWN = { target: 'off', expected_s: 20, limit_s: 180, label: 'Shutting down', usual: 'usually under 30 s', late: 'The PC still looks on after {clock}.' }

test('progress: fills over the usual time, creeps, finishes, times out', () => {
  assert.equal(transitionProgress(WAKE, 0, 30000, 'off').pct, 40)
  const late = transitionProgress(WAKE, 0, 120000, 'off')
  assert.ok(late.pct > 80 && late.pct < 95 && !late.done)
  assert.equal(late.text, 'Waking the PC… 2:00 (usually about a minute)')
  const done = transitionProgress(WAKE, 0, 45000, 'on')
  assert.deepEqual([done.pct, done.done], [100, true])
  const stuck = transitionProgress(DOWN, 0, 200000, 'on')
  assert.equal(stuck.timedOut, true)
  assert.equal(stuck.text, 'The PC still looks on after 3:20.')
  assert.equal(transitionProgress(DOWN, 0, 10000, 'off').done, true)
  assert.equal(transitionProgress(undefined, 0, 1, 'on'), null)
})

test('a shutdown no SSH route reached waits for the power guard', () => {
  assert.equal(shutdownKind({ status: 'sent' }), 'shutdown')
  assert.equal(shutdownKind({ status: 'requested' }), 'shutdown_requested')
  assert.equal(shutdownKind({ status: 'shutdown command sent' }), 'shutdown')
  assert.equal(progressStatus('shutdown_requested', { status: 'off', guard_off: false }), 'on')
  assert.equal(progressStatus('shutdown_requested', { status: 'off', guard_off: true }), 'off')
  assert.equal(progressStatus('shutdown', { status: 'off' }), 'off')
})

test('lease hours and the refresh pace', () => {
  assert.ok(validLeaseHours('4') && validLeaseHours(168))
  assert.ok(!validLeaseHours('0') && !validLeaseHours('169') && !validLeaseHours('x'))
  assert.ok(POLL_MS.idle <= 2000 && POLL_MS.transition < POLL_MS.idle)
})
