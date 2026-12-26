import test from 'node:test'
import assert from 'node:assert/strict'
import { doneLabel, needsInput, splitActions } from '../../src/reviewCard.js'

const act = (id, needs = []) => ({ id, needs, label: id })

test('a flight card keeps its answers ahead of snooze, the suggested one first', () => {
  const ex = { suggestion: { action: 'add_flight' },
    actions: [act('add_flight'), act('edit_flight', ['flight']), act('not_a_flight'), act('snooze', ['until']), act('ask_later')] }
  assert.deepEqual(splitActions(ex).rest.map((a) => a.id), ['add_flight', 'edit_flight', 'not_a_flight', 'snooze', 'ask_later'])
})

test('fix details and replace open a form', () => {
  assert.equal(needsInput(act('edit_flight', ['flight']), { action: 'add_flight', params: {} }), true)
  assert.equal(needsInput(act('replace_entry', ['flight']), null), true)
  assert.equal(needsInput(act('add_flight'), null), false)
  assert.equal(doneLabel('replace_entry'), 'Replaced your entry')
})
