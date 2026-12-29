// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseAmount } from '../../src/openaiBudget.js'

test('parseAmount takes dollars and cents only', () => {
  assert.equal(parseAmount(' $12.50 '), 12.5)
  assert.equal(parseAmount('0'), 0)
  for (const bad of ['', '-1', '1e3', '12.345', 'ten', '10001']) assert.equal(parseAmount(bad), null, bad)
})
