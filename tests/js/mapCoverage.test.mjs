import test from 'node:test'
import assert from 'node:assert/strict'
import { coverageOpacity, coverageQuery, squareFeatures, squareText } from '../../src/components/map/coverage.js'

test('the query carries the visible bounds and zoom', () => {
  const bounds = { getWest: () => -190.123456, getSouth: () => -40, getEast: () => -110, getNorth: () => 5.5 }
  assert.equal(coverageQuery(bounds, 3.25), 'west=-190.12346&south=-40.00000&east=-110.00000&north=5.50000&zoom=3.25000')
})

test('rows become closed squares that keep their day count and dates', () => {
  const [f] = squareFeatures([[1, 2, 3, 4, 7, '2026-12-01', '2026-12-09']])
  assert.deepEqual(f.geometry.coordinates[0], [[1, 2], [3, 2], [3, 4], [1, 4], [1, 2]])
  assert.deepEqual(f.properties, { days: 7, first: '2026-12-01', last: '2026-12-09' })
  assert.deepEqual(squareFeatures(), [])
})

test('more days shade darker', () => {
  assert.deepEqual(coverageOpacity, ['step', ['get', 'days'], 0.3, 2, 0.5, 5, 0.7, 20, 0.9])
})

test('a tap says how often and when', () => {
  assert.equal(squareText({ days: 1, first: '2026-06-10', last: '2026-06-10' }), '1 day \u00b7 10 Jun 2026')
  assert.equal(squareText({ days: 3, first: '2026-06-10', last: '2026-12-27' }), '3 days \u00b7 first 10 Jun 2026 \u00b7 last 27 Dec 2026')
})
