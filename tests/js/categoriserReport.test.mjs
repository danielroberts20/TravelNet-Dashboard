import test from 'node:test'
import assert from 'node:assert/strict'
import { calibrationPoints, categoryRows, confusionGrid, defaultMethod, headline, pct, range } from '../../src/categoriserReport.js'

const method = {
  key: 'model',
  per_category: { Groceries: { support: 2 }, 'Food & Dining': { support: 5 }, Shopping: { support: 0 } },
  confusion: { 'Food & Dining': { 'Food & Dining': 4, Shopping: 1 }, Groceries: { Groceries: 2 } },
  calibration: { bins: [{ confidence: 0.75, accuracy: 0.5, n: 4 }] },
}

test('pct', () => {
  assert.equal(pct(0.8866), '88.7%')
  assert.equal(pct(1), '100%')
  assert.equal(pct(null), 'n/a')
})

test('range', () => {
  assert.equal(range([0.84, 0.9209]), '84–92%')
  assert.equal(range(undefined), '')
})

test('the headline is live, new design and what still goes to OpenAI', () => {
  const report = { holdout: { n: 10 }, methods: [
    { key: 'live', accuracy_sub: 0.8 }, { key: 'layered', accuracy_sub: 0.9, openai_share: 0.2 }] }
  assert.deepEqual(headline(report).map((t) => t.value), ['80%', '90%', '20%'])
  assert.deepEqual(headline({ methods: [{ key: 'model', accuracy_sub: 0.7 }] }).map((t) => t.label), ['Local model'])
  assert.deepEqual(headline(null), [])
})

test('the live method is shown first when the report has it', () => {
  assert.equal(defaultMethod({ methods: [{ key: 'model' }, { key: 'live' }] }), 'live')
  assert.equal(defaultMethod({ methods: [{ key: 'model' }] }), 'model')
  assert.equal(defaultMethod(null), '')
})

test('categories are ordered by how many test rows they have, and the grid follows that order', () => {
  assert.deepEqual(categoryRows(method).map((r) => r.category), ['Food & Dining', 'Groceries', 'Shopping'])
  assert.deepEqual(confusionGrid(method).rows, [[4, 0, 1], [0, 2, 0], [0, 0, 0]])
})

test('calibration points are placed with accuracy upwards', () => {
  assert.deepEqual(calibrationPoints(method, 200).map((p) => [p.x, p.y]), [[150, 100]])
})
