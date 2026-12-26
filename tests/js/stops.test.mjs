import test from 'node:test'
import assert from 'node:assert/strict'
import { stopPoints } from '../../src/pages/places/stops.js'

test('a stop becomes a labelled point', () => {
  const at = '2026-01-05T12:00:00Z'
  const out = stopPoints([{ latitude: 1, longitude: 2, from: at, minutes: 75 }, { latitude: 1, longitude: 2, from: at, minutes: 12 }], 'UTC')
  assert.deepEqual(out.map(p => p.label), ['5 Jan 2026, 1h 15m', '5 Jan 2026, 12 min'])
})
