import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reloadOnce } from '../../src/chunkReload.js'

const store = () => {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }
}

test('reloads once, then not again within a minute', () => {
  const storage = store()
  let reloads = 0
  const opts = { storage, online: true, reload: () => { reloads += 1 } }
  assert.equal(reloadOnce({ ...opts, now: 1_000_000 }), true)
  assert.equal(reloadOnce({ ...opts, now: 1_030_000 }), false)
  assert.equal(reloadOnce({ ...opts, now: 1_070_000 }), true)
  assert.equal(reloads, 2)
})

test('never reloads offline or without storage', () => {
  const reload = () => assert.fail('reloaded')
  assert.equal(reloadOnce({ storage: store(), online: false, reload }), false)
  const broken = { getItem: () => { throw new Error('blocked') }, setItem: () => {} }
  assert.equal(reloadOnce({ storage: broken, online: true, reload }), false)
})
