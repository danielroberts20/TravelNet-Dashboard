// Run with:  node --test tests/js/
// The demo build decides what to show from the demo server's refusal codes; anything else must pass through untouched.
import test from 'node:test'
import assert from 'node:assert/strict'

import { classifyDemoResponse, REASON_TEXT } from '../../src/demoErrors.js'

test('no session, limit, rate limit and read-only refusals are recognised', () => {
  assert.deepEqual(classifyDemoResponse(401, { demo: 'no_session' }), { type: 'no_session' })
  assert.deepEqual(classifyDemoResponse(429, { demo: 'limit_reached', reason: 'time' }), { type: 'limit_reached', reason: 'time' })
  assert.equal(classifyDemoResponse(429, { demo: 'rate_limited', error: 'slow' }).type, 'rate_limited')
  assert.equal(classifyDemoResponse(403, { demo: 'read_only', error: 'x' }).type, 'read_only')
})

test('ordinary errors are not treated as demo refusals', () => {
  assert.equal(classifyDemoResponse(401, { error: 'Unauthorized' }), null)
  assert.equal(classifyDemoResponse(403, { error: 'Missing X-Requested-With header' }), null)
  assert.equal(classifyDemoResponse(429, null), null)
  assert.equal(classifyDemoResponse(404, { demo: 'unavailable' }), null)
  assert.equal(classifyDemoResponse(401, { demo: 'read_only' }), null)   // right code, wrong status
})

test('every session-end reason the server can send has a message', () => {
  for (const r of ['time', 'requests', 'blocked_writes']) assert.ok(REASON_TEXT[r])
})
