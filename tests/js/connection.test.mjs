// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { isSessionRedirect, probeBackend, confirmOutage } from '../../src/connection.js'

const fetchReturning = (resp) => async () => resp
const fetchThrowing = async () => { throw new TypeError('Load failed') }

test('an opaque redirect is a session redirect, a normal answer is not', () => {
  assert.equal(isSessionRedirect({ type: 'opaqueredirect', status: 0, ok: false }), true)
  assert.equal(isSessionRedirect({ type: 'basic', status: 200, ok: true }), false)
  assert.equal(isSessionRedirect(null), false)
})

test('probe: 200 is ok, redirect is expired, error status or throw is down', async () => {
  assert.equal(await probeBackend(fetchReturning({ type: 'basic', ok: true })), 'ok')
  assert.equal(await probeBackend(fetchReturning({ type: 'opaqueredirect', ok: false })), 'expired')
  assert.equal(await probeBackend(fetchReturning({ type: 'basic', ok: false, status: 502 })), 'down')
  assert.equal(await probeBackend(fetchThrowing), 'down')
})

test('probe asks /healthz and never follows redirects', async () => {
  let seen
  await probeBackend(async (u, o) => { seen = [u, o]; return { type: 'basic', ok: true } }, 'https://api.example')
  assert.equal(seen[0], 'https://api.example/healthz')
  assert.equal(seen[1].redirect, 'manual')
})

test('a blip that recovers on a later probe is not an outage', async () => {
  const answers = ['down', 'ok']
  const r = await confirmOutage(async () => answers.shift(), { sleep: async () => {} })
  assert.equal(r, 'ok')
})

test('three failed probes in a row confirm the outage; a redirect short-circuits', async () => {
  let n = 0
  assert.equal(await confirmOutage(async () => { n++; return 'down' }, { sleep: async () => {} }), 'down')
  assert.equal(n, 3)
  assert.equal(await confirmOutage(async () => 'expired', { sleep: async () => {} }), 'expired')
})
