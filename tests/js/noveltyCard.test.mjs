import test from 'node:test'
import assert from 'node:assert/strict'
import { barTitle, pct, stretchName } from '../../src/noveltyCard.js'

test('pct', () => {
  assert.deepEqual([null, 0, 0.125, 1].map(pct), ['—', '0%', '13%', '100%'])
})
test('barTitle', () => {
  assert.equal(barTitle({ new: null }, 'Mon 1'), 'Mon 1: no GPS')
  assert.equal(barTitle({ new: 0.2, simple: 0.3, warmup: false }, 'Mon 1'), 'Mon 1: 20% new, simple method 30%')
  assert.equal(barTitle({ new: 0.9, simple: null, warmup: true }, 'Mon 1'), 'Mon 1: 90% new (warm-up)')
})
test('stretchName falls back to the code', () => {
  assert.equal(stretchName({ country: 'Exampleland', country_code: 'XX' }), 'Exampleland')
  assert.equal(stretchName({ country_code: 'XX' }), 'XX')
  assert.equal(stretchName({}), 'Unknown country')
})
