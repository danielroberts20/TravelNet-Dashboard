import assert from 'node:assert/strict'
import test from 'node:test'
import { daysBack, extent, linePath, median, valueText } from '../../src/settlingCard.js'

test('sleep midpoint reads as a clock time, also before midnight', () => {
  assert.equal(valueText({ clock: true }, -1.5), '22:30')
  assert.equal(valueText({ digits: 0, unit: ' ms' }, 61.4), '61 ms')
  assert.equal(valueText({ digits: 0 }, null), '—')
})

test('a line breaks over a missing day', () => {
  assert.equal(linePath([0, null, 1], 3, [0, 1], 10, 10), 'M0.0 10.0M10.0 0.0')
})

test('days to settle, medians and ranges', () => {
  assert.equal(daysBack(5), 12)
  assert.equal(daysBack(null), null)
  assert.equal(median([3, null, 1, 2]), 2)
  assert.deepEqual(extent([{ points: [2, 2], usual: null }]), [1, 3])
})
