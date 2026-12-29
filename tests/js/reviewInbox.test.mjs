import test from 'node:test'
import assert from 'node:assert/strict'
import { actionRows, filterSearch, keyPick, listUrl, plan, postBody, readFilters, ready, startValues } from '../../src/reviewInbox.js'

const field = (key, type, extra = {}) => ({ key, type, required: true, in: 'params', current: null, options_by: null, options: null, value: null, ...extra })
const action = (id, extra = {}) => ({ id, direct: false, confirm: false, chip: false, suggested: false, fields: [], body: { action: id, params: {} }, ...extra })
const reason = field('reason', 'choice', { options: [{ value: 'known_quirk' }, { value: 'other' }], value: 'known_quirk' })
const note = field('note', 'text', { required: false, in: 'note' })

test('filters are read from the address, with safe defaults', () => {
  const f = readFilters(new URLSearchParams('area=location&view=rules&item=9x'))
  assert.equal(f.area, 'location')
  assert.equal(f.view, 'open')                    // rules are finance only
  assert.equal(f.item, '')
  assert.equal(listUrl({ area: 'all', view: 'recent', kind: '', item: '12' }), '/api/v1/review?area=all&view=open&item=12')
  assert.deepEqual(filterSearch({ area: 'finance', kind: 'category_check' }), { area: 'finance', kind: 'category_check' })
})

test('field values reach params and the note goes beside them', () => {
  const a = action('dismiss', { fields: [reason, note], body: { action: 'dismiss', params: {}, expected: 'h' } })
  const values = { ...startValues(a.fields), note: '  seen it ' }
  assert.ok(ready(a.fields, values))
  assert.deepEqual(postBody(a, values), { action: 'dismiss', params: { reason: 'known_quirk' }, expected: 'h', note: 'seen it' })
})

test('an edit sends only what changed, and needs a change', () => {
  const fields = [field('amount', 'decimal', { required: false, value: -10, current: -10 }),
    field('description', 'text', { required: false, value: 'Shop', current: 'Shop' })]
  const a = action('edit', { fields, body: { action: 'edit', params: {} } })
  assert.equal(ready(fields, startValues(fields)), false)
  assert.deepEqual(postBody(a, { amount: '-10.5', description: 'Shop' }).params, { amount: -10.5 })
})

test('required, pattern, dependent and multi-choice fields are checked', () => {
  const sub = field('sub_category', 'choice', { options_by: 'category', option_sets: { Food: [{ value: 'Cafe' }] } })
  assert.equal(ready([sub], { category: 'Travel', sub_category: 'Cafe' }), false)
  assert.equal(ready([sub], { category: 'Food', sub_category: 'Cafe' }), true)
  const iata = field('origin_iata', 'text', { pattern: '[A-Za-z]{3}' })
  assert.equal(ready([iata], { origin_iata: 'AB' }), false)
  assert.equal(ready([field('modes', 'choices', { min_choices: 2 })], { modes: ['walk'] }), false)
  assert.equal(ready([field('name', 'text')], { name: '  ' }), false)
})

test('keys and swipes never edit, and open a form where a choice is needed', () => {
  const card = { suggestion: { action: 'edit' }, actions: [action('edit', { confirm: true }), action('snooze', { fields: [reason] })] }
  assert.equal(plan(card, 'apply').kind, 'form')
  assert.equal(plan(card, 'edit').kind, 'form')
  assert.equal(plan(card, 'dismiss').kind, 'none')
  const zero = { suggestion: { action: 'dismiss' }, actions: [action('dismiss', { direct: true, fields: [reason] })] }
  assert.equal(plan(zero, 'swipe-left').kind, 'run')
  assert.equal(plan(zero, 'dismiss').kind, 'form')
  assert.equal(plan({ suggestion: null, actions: [] }, 'apply').kind, 'none')
})

test('number keys pick a reason or a time', () => {
  assert.equal(keyPick(action('dismiss', { fields: [reason] }), '2'), 'other')
  const until = field('until', 'choice', { options: [{ value: '1d' }, { value: '7d' }] })
  assert.equal(keyPick(action('snooze', { fields: [until] }), '7'), '7d')
  assert.equal(keyPick(action('snooze', { fields: [until] }), 'u'), null)
})

test('one-tap answers, main choices and putting off are kept apart', () => {
  const rows = actionRows({ actions: [action('mode_walk', { chip: true }), action('dismiss', { suggested: true }), action('snooze')] })
  assert.deepEqual([rows.chips.length, rows.main[0].id, rows.later[0].id], [1, 'dismiss', 'snooze'])
})
