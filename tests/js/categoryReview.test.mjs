// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  subOptions, isValidChoice, isChange, agreementLabel, formatAmount, confidenceTone, answerLabel,
} from '../../src/categoryReview.js'

const cats = { Groceries: ['Supermarket', 'Convenience Store'], Housing: ['Rent'] }

test('sub-categories come only from the chosen category', () => {
  assert.deepEqual(subOptions(cats, 'Groceries'), ['Supermarket', 'Convenience Store'])
  assert.deepEqual(subOptions(cats, 'Nope'), [])
  assert.deepEqual(subOptions(null, 'Groceries'), [])
})

test('a mismatched pair is not a valid choice', () => {
  assert.equal(isValidChoice(cats, 'Groceries', 'Supermarket'), true)
  assert.equal(isValidChoice(cats, 'Groceries', 'Rent'), false)
})

test('isChange compares both parts', () => {
  const item = { category: 'Groceries', sub_category: 'Supermarket' }
  assert.equal(isChange(item, 'Groceries', 'Supermarket'), false)
  assert.equal(isChange(item, 'Groceries', 'Convenience Store'), true)
  assert.equal(isChange(item, 'Housing', 'Supermarket'), true)
})

test('agreement shows n/a before any review and a rounded percent after', () => {
  assert.equal(agreementLabel({ reviewed: 0, agreement: null }), 'n/a')
  assert.equal(agreementLabel(null), 'n/a')
  assert.equal(agreementLabel({ reviewed: 40, agreement: 0.855 }), '86%')
})

test('amounts show direction and the sterling value for other currencies', () => {
  assert.equal(formatAmount({ amount: -3.4, currency: 'GBP', amount_gbp: -3.4 }), '-3.40 GBP')
  assert.equal(formatAmount({ amount: -5, currency: 'USD', amount_gbp: -3.9 }), '-5.00 USD (about -£3.90)')
  assert.equal(formatAmount({ amount: 10, currency: 'AUD', amount_gbp: null }), '+10.00 AUD')
})

test('confidence tone', () => {
  assert.equal(confidenceTone(0.95), 'green')
  assert.equal(confidenceTone(0.8), 'yellow')
  assert.equal(confidenceTone(0.4), 'red')
  assert.equal(confidenceTone(null), 'dim')
})

test('answer label', () => {
  assert.equal(answerLabel(null), '')
  assert.equal(answerLabel({ verdict: 'confirmed' }), 'Confirmed')
  assert.equal(answerLabel({ verdict: 'corrected', category: 'Groceries', sub_category: 'Supermarket' }),
    'Changed to Groceries / Supermarket')
})
