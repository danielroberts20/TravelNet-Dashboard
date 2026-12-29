import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatDuration, listPlaces } from '../../src/places.js'

const PLACES = [
  { id: 1, label: 'Invented Hostel', notes: 'bunk 4', visit_count: 2, first_seen: '2026-01-01', last_visited: '2026-01-05', sub_place_count: 1, sub_place_names: ['Kitchen'] },
  { id: 2, label: null, notes: null, visit_count: 9, first_seen: '2026-01-03', last_visited: null, sub_place_count: 0 },
  { id: 3, label: 'Made-up Cafe', notes: null, visit_count: 1, first_seen: '2026-01-02', last_visited: '2026-01-09', sub_place_count: 0 },
]
const ids = (opts) => listPlaces(PLACES, { on: new Set(), query: '', sort: 'recent', ...opts }).map((p) => p.id)

test('lists the last visited first and sorts by the choice', () => {
  assert.deepEqual(ids({}), [3, 1, 2])
  assert.deepEqual(ids({ sort: 'visits' }), [2, 1, 3])
  assert.deepEqual(ids({ sort: 'name' }), [1, 3, 2])
})

test('filters can be on together and the search reaches sub-place names', () => {
  assert.deepEqual(ids({ on: new Set(['noNotes']) }), [3, 2])
  assert.deepEqual(ids({ on: new Set(['noNotes', 'unlabelledOnly']) }), [2])
  assert.deepEqual(ids({ query: 'kitch' }), [1])
  assert.deepEqual(ids({ query: ' 2 ' }), [2])
})

test('writes a length of time', () => {
  assert.equal(formatDuration(null), null)
  assert.equal(formatDuration(59), '59m')
  assert.equal(formatDuration(125), '2h 5m')
  assert.equal(formatDuration(3000), '2d 2h')
})
