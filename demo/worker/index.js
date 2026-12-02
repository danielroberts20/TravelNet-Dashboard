// Keep-alive for the demo API (Render's free tier sleeps after ~15 minutes without traffic) and its dead-man's
// switch: every run calls the API's /healthz, then tells Healthchecks.io whether that worked. If this Worker, DNS,
// Render or the demo API stops working, the check goes quiet or fails and Healthchecks.io alerts.
//
// Secrets: HC_PING_URL is a Wrangler secret (never in this repository). TARGET_URL is public and set in wrangler.toml.

export const ATTEMPTS = 4          // a cold start takes up to ~1 minute; 4 x 15 s + 3 x 10 s covers it in one run
export const TIMEOUT_MS = 15000
export const PAUSE_MS = 10000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function probe(fetchImpl, url) {
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cf: { cacheTtl: 0 }, headers: { 'Cache-Control': 'no-cache' } })
    const body = (await r.text()).trim()
    if (r.status === 200 && body === 'ok') return { ok: true }
    return { ok: false, reason: `HTTP ${r.status}` }
  } catch (e) {
    return { ok: false, reason: e && e.name === 'TimeoutError' ? 'timeout' : 'unreachable' }
  }
}

// Returns { ok, attempts, reason }. `deps` lets tests replace fetch and sleep.
export async function checkDemo(env, deps = {}) {
  const fetchImpl = deps.fetch || fetch
  const wait = deps.sleep || sleep
  let last = { ok: false, reason: 'not tried' }
  for (let i = 1; i <= ATTEMPTS; i++) {
    last = await probe(fetchImpl, env.TARGET_URL)
    if (last.ok) return { ok: true, attempts: i }
    if (i < ATTEMPTS) await wait(PAUSE_MS)
  }
  return { ok: false, attempts: ATTEMPTS, reason: last.reason }
}

// Tell Healthchecks.io. A failure here must never make the Worker itself error, so it is swallowed.
export async function report(env, result, deps = {}) {
  if (!env.HC_PING_URL) return
  const fetchImpl = deps.fetch || fetch
  const base = env.HC_PING_URL.replace(/\/+$/, '')
  try {
    if (result.ok) await fetchImpl(base)
    else await fetchImpl(`${base}/fail`, { method: 'POST', body: `demo API check failed: ${result.reason} after ${result.attempts} tries` })
  } catch { /* Healthchecks.io will notice the missing ping */ }
}

export default {
  async scheduled(_event, env) {
    // Awaited (not waitUntil) so the whole run, including a slow cold start, counts as the scheduled invocation.
    await report(env, await checkDemo(env))
  },
  // No public page: anything that reaches the Worker over HTTP gets a plain 404.
  async fetch() {
    return new Response('Not found', { status: 404 })
  },
}
