import assert from 'node:assert/strict'
import test from 'node:test'
import { COLOURS, OTHER, colourKeys, colourOf, groupName, positions, sureness, valueText } from '../../src/embeddingsCard.js'

test('shares read as percentages and a single day says yes or no', () => {
  assert.equal(valueText('away_morning', 0.4), '40%')
  assert.equal(valueText('transit', 1, true), 'yes')
  assert.equal(valueText('transit', 0.5), '50%')
  assert.equal(valueText('steps', 14012.4), '14,012')
  assert.equal(valueText('sleep_hours', 7.25), '7.3')
  assert.equal(valueText('steps', null), '—')
})

test('the three commonest keys get the colours and the rest are grey', () => {
  const days = ['b', 'a', 'a', 'c', 'c', 'c', 'd', 'd', null].map((country) => ({ country }))
  const keys = colourKeys(days, 'country')
  assert.deepEqual(keys, ['c', 'a', 'd'])
  assert.equal(colourOf(keys, 'c'), COLOURS[0])
  assert.equal(colourOf(keys, 'b'), OTHER)
  assert.equal(groupName(0), 'Group 1')
  assert.equal(groupName(null), 'No clear group')
  assert.equal(sureness({ group: 0, sure: 0.92 }), ' (92% sure)')
  assert.equal(sureness({ group: null, sure: 0.45 }), ' (the closest was only 45% sure)')
  assert.equal(sureness({ group: 1, sure: null }), ' (placed from its nearest days)')
})

test('days are placed inside the box, and one spot does not divide by nothing', () => {
  const at = positions([{ date: 'a', x: 0, y: 5 }, { date: 'b', x: 10, y: 5 }], 100, 50, 10)
  assert.deepEqual([at.get('a'), at.get('b')], [[10, 10], [90, 10]])
})
