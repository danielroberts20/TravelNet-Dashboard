// Run with:  DEMO_BUNDLE_DIR=dist-demo node --test tests/js/     (after `npm run build:demo`; skipped otherwise)
// The demo bundle is public on Pages, so it must not contain the real tailnet name, private hosts or webhook endpoints.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.DEMO_BUNDLE_DIR
const FORBIDDEN = ['ts.net', 'tail186ff8', 'admin.travelnet.dev', 'public.travelnet.dev', 'pushcut', 'hc-ping.com']

function walk(d, out = []) {
  for (const n of readdirSync(d)) {
    const p = join(d, n)
    statSync(p).isDirectory() ? walk(p, out) : out.push(p)
  }
  return out
}

test('demo bundle holds no private hostnames', { skip: !dir || !existsSync(dir) }, () => {
  for (const f of walk(dir).filter(f => /\.(js|css|html|json|webmanifest)$/.test(f))) {
    const text = readFileSync(f, 'utf8').toLowerCase()
    for (const bad of FORBIDDEN) assert.ok(!text.includes(bad), `${f} contains ${bad}`)
  }
})
