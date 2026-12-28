import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DESTINATIONS, BAR, MORE, under } from '../../src/menu.js'

test('nine destinations, split between the phone bar and More', () => {
  assert.equal(DESTINATIONS.length, 9)
  assert.deepEqual(BAR.map((d) => d.label), ['Today', 'Review', 'Location', 'Journal'])
  assert.deepEqual(MORE.map((d) => d.label), ['Finance', 'Health', 'Insights', 'Trevor', 'System'])
})

test('a page belongs to its own destination only', () => {
  assert.ok(under('/system/db/table/x', '/system'))
  assert.ok(under('/', '/'))
  assert.ok(!under('/finance', '/'))
  assert.ok(!under('/finance-old', '/finance'))
})
