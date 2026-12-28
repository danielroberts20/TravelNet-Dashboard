import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultPair, legName, number, pounds, spendRows } from '../../src/destinationsCard.js'

const leg = (country_code, start, extra = {}) => ({ country_code, start, closest: [], spend: { per_day: 10, categories: {} }, ...extra })

test('leg names and values', () => {
  assert.equal(legName({ country_code: 'nz', kind: 'road' }), 'New Zealand · on the road')
  assert.equal(legName({ country_code: 'nz', kind: 'country' }), 'New Zealand')
  assert.equal(number(1234.56, 1, ' km'), '1,234.6 km')
  assert.equal(number(null), '—')
  assert.equal(pounds(4), '£4.00')
})

test('the latest leg is set beside the one most like it', () => {
  const legs = [leg('aa', '1'), leg('bb', '2'), leg('cc', '3', { closest: [{ country_code: 'aa', start: '1' }] })]
  assert.deepEqual(defaultPair(legs), ['cc 3', 'aa 1'])
  assert.deepEqual(defaultPair(legs.slice(0, 2)), ['bb 2', 'aa 1'])
  assert.deepEqual(defaultPair(legs.slice(0, 1)), ['aa 1', ''])
  assert.deepEqual(defaultPair([]), ['', ''])
})

test('spend rows take both legs, largest first, and stay empty where nothing is known', () => {
  const a = leg('aa', '1', { spend: { per_day: 9, categories: { Groceries: 5, Shopping: 4 } } })
  const b = leg('bb', '2', { spend: { per_day: 12, categories: { Shopping: 12 } } })
  assert.deepEqual(spendRows([a, b]), [['Shopping', [4, 12]], ['Groceries', [5, 0]]])
  assert.deepEqual(spendRows([a, leg('cc', '3', { spend: { per_day: null, categories: {} } })])[0], ['Groceries', [5, null]])
})
