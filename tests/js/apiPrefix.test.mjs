// Run with:  node --test tests/js/
// The demo frontend is hosted on a different host from its API, so nothing may open an API address directly:
// event streams and downloads must go through src/api.js (apiUrl / openEventSource), which adds the API address.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SRC = new URL('../../src', import.meta.url).pathname

function files(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.(jsx?|mjs)$/.test(name)) out.push(p)
  }
  return out
}

const sources = files(SRC).filter(f => !f.endsWith('/api.js')).map(f => [f.slice(SRC.length + 1), readFileSync(f, 'utf8')])

test('no file opens an EventSource directly', () => {
  for (const [name, text] of sources) assert.ok(!/new EventSource\(/.test(text), `${name} must use openEventSource`)
})

test('no file fetches an API address without the API prefix', () => {
  for (const [name, text] of sources) {
    assert.ok(!/\bfetch\(\s*['"`]\//.test(text), `${name} calls fetch() with a bare path; use apiFetch or apiUrl`)
  }
})

test('download links carry the API prefix', () => {
  for (const [name, text] of sources) {
    assert.ok(!/href=(?:"|\{`)\/(?:db|api|logs)\//.test(text), `${name} has a bare API link; wrap it in apiUrl()`)
  }
})
