// Run with:  node --test tests/js/
// The demo build is public, so its settings must come only from demo/env (never a developer's .env.local, which holds
// the internal docs address), and its docs link must be the public docs site.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadEnv } from 'vite'

import config from '../../vite.config.js'

const demo = config({ mode: 'demo' })
const real = config({ mode: 'production' })

test('the demo build reads env files from demo/env only; the real build is unchanged', () => {
  assert.equal(demo.envDir, 'demo/env')
  assert.equal(real.envDir, undefined)
})

test('demo/env holds just the committed demo settings', () => {
  assert.deepEqual(readdirSync('demo/env', { all: true }).sort(), ['.env.demo'])
})

test('demo settings: public docs, demo flag, API host, Watchdog demo page', () => {
  const env = loadEnv('demo', resolve(demo.envDir), 'VITE_')
  assert.equal(env.VITE_DEMO, '1')
  assert.equal(env.VITE_DOCS_URL, 'https://docs.travelnet.dev')
  assert.equal(env.VITE_API_BASE_URL, 'https://dashboard-api.travelnet.dev')
  assert.equal(env.VITE_WATCHDOG_URL, '/watchdog/')
})
