import test from 'node:test'
import assert from 'node:assert/strict'
import { bucket, domainPct, streaks, recentGaps, missingDomains } from '../../src/coverage.js'

const d = (date, score) => ({ date, score })

test('bucket', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(bucket), [0, 1, 1, 2, 2, 3])
})
test('domainPct', () => {
  assert.equal(domainPct([{ spend_complete: 1 }, { spend_complete: 0 }, { spend_complete: 1 }], 'spend'), 66.7)
  assert.equal(domainPct([], 'spend'), 0)
})
test('streaks', () => {
  assert.deepEqual(streaks([5, 5, 3, 5, 5, 5].map((s, i) => d(`d${i}`, s))), { current: 3, longest: 3 })
  assert.deepEqual(streaks([d('a', 5), d('b', 5), d('c', 2)]), { current: 0, longest: 2 })
})
test('recentGaps skips empty and full days, newest first', () => {
  assert.deepEqual(recentGaps([d('a', 0), d('b', 4), d('c', 5), d('d', 2)]).map(x => x.date), ['d', 'b'])
})
test('missingDomains', () => {
  assert.deepEqual(missingDomains({ health_complete: 1, location_complete: 0, pi_complete: 1, spend_complete: 0, weather_complete: 1 }), ['location', 'spend'])
})
