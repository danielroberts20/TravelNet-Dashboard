import test from 'node:test'
import assert from 'node:assert/strict'
import { purposeWords, bar, runDates, runTitle } from '../../src/phasesCard.js'

test('runTitle prefers the owner\'s name', () => {
  assert.equal(runTitle({ phase: 'settled', name: 'Invented farm', country: 'Demoland' }), 'Invented farm')
  assert.equal(runTitle({ phase: 'moving', country_code: 'xx' }), 'Moving in xx')
})

test('runDates', () => {
  assert.equal(runDates({ days: 1 }, '1 Jan', '1 Jan'), '1 Jan · 1 day')
  assert.equal(runDates({ days: 3 }, '1 Jan', '3 Jan'), '1 Jan to 3 Jan · 3 days')
  assert.equal(runDates({ days: 3, open: true }, '1 Jan', '3 Jan'), '1 Jan to now · 3 days')
})

test('bar is oldest first and adds to one', () => {
  const out = bar([{ first: 'b', phase: 'settled', days: 3 }, { first: 'a', phase: 'moving', days: 1 }])
  assert.deepEqual(out.map((b) => [b.key, b.share]), [['a', 0.25], ['b', 0.75]])
  assert.deepEqual(bar([]), [])
})

test("the purpose is hedged until the owner has answered", () => {
  assert.equal(purposeWords({ purpose: "working" }), "looks like working")
  assert.equal(purposeWords({ purpose: "exploring", purpose_confirmed: true }), "exploring")
})
