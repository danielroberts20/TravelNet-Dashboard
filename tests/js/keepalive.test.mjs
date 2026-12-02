// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import worker, { checkDemo, report, ATTEMPTS } from '../../demo/worker/index.js'

const ENV = { TARGET_URL: 'https://api.example/healthz', HC_PING_URL: 'https://hc.example/ping/abc' }
const noWait = { sleep: async () => {} }
const answer = (status, body) => async () => new Response(body, { status })

test('a healthy API succeeds on the first try', async () => {
  const r = await checkDemo(ENV, { ...noWait, fetch: answer(200, 'ok\n') })
  assert.deepEqual(r, { ok: true, attempts: 1 })
})

test('a cold start (errors, then ok) still counts as success', async () => {
  let n = 0
  const r = await checkDemo(ENV, { ...noWait, fetch: async () => { n++; return n < 3 ? new Response('waking', { status: 503 }) : new Response('ok') } })
  assert.deepEqual(r, { ok: true, attempts: 3 })
})

test('persistent failure reports the reason after all attempts', async () => {
  const r = await checkDemo(ENV, { ...noWait, fetch: answer(502, 'bad gateway') })
  assert.deepEqual(r, { ok: false, attempts: ATTEMPTS, reason: 'HTTP 502' })
})

test('a wrong body or an unreachable host is a failure', async () => {
  assert.equal((await checkDemo(ENV, { ...noWait, fetch: answer(200, '<html>splash</html>') })).ok, false)
  const down = await checkDemo(ENV, { ...noWait, fetch: async () => { throw new TypeError('network') } })
  assert.equal(down.reason, 'unreachable')
})

test('success pings the check, failure pings /fail', async () => {
  const calls = []
  const rec = async (url, init) => { calls.push([url, init && init.method]); return new Response('') }
  await report(ENV, { ok: true, attempts: 1 }, { fetch: rec })
  await report({ ...ENV, HC_PING_URL: 'https://hc.example/ping/abc/' }, { ok: false, attempts: 4, reason: 'timeout' }, { fetch: rec })
  assert.deepEqual(calls, [['https://hc.example/ping/abc', undefined], ['https://hc.example/ping/abc/fail', 'POST']])
})

test('a Healthchecks.io outage or a missing secret never throws', async () => {
  await report(ENV, { ok: true, attempts: 1 }, { fetch: async () => { throw new Error('hc down') } })
  await report({ TARGET_URL: ENV.TARGET_URL }, { ok: true, attempts: 1 }, { fetch: async () => { throw new Error('must not be called') } })
})

test('the Worker serves no page', async () => {
  const r = await worker.fetch()
  assert.equal(r.status, 404)
})

test('wrangler.toml has the 5 minute cron, a public target and no secret', () => {
  const toml = readFileSync(new URL('../../demo/worker/wrangler.toml', import.meta.url), 'utf8')
  assert.match(toml, /crons = \["\*\/5 \* \* \* \*"\]/)
  assert.match(toml, /TARGET_URL = "https:\/\/dashboard-api\.travelnet\.dev\/healthz"/)
  assert.match(toml, /workers_dev = false/)
  const active = toml.split('\n').filter(l => !l.trim().startsWith('#')).join('\n').toLowerCase()
  for (const bad of ['hc-ping', 'healthchecks.io', 'pushcut', 'ts.net', 'token']) assert.ok(!active.includes(bad), bad)
})

test('the scheduled handler checks the API, then pings Healthchecks.io', async () => {
  const seen = []
  const real = globalThis.fetch
  globalThis.fetch = async (url) => { seen.push(String(url)); return new Response(String(url).includes('healthz') ? 'ok' : '') }
  try { await worker.scheduled({}, ENV) } finally { globalThis.fetch = real }
  assert.deepEqual(seen, ['https://api.example/healthz', 'https://hc.example/ping/abc'])
})
