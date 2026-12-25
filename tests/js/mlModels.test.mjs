import test from 'node:test'
import assert from 'node:assert/strict'
import { LOCATION_MODELS, modelRows, scoreLabel } from '../../src/mlModels.js'

test('every planned model has a row, built or not', () => {
  const rows = modelRows([{ model: 'loc_novelty', mode: 'shadow' }, { model: 'loc_extra', mode: 'live' }])
  assert.equal(rows.length, LOCATION_MODELS.length + 1)
  assert.deepEqual([rows[0].name, rows[0].built, rows[0].mode], ['Movement novelty', true, 'shadow'])
  assert.equal(rows[1].built, false)
  assert.deepEqual([rows.at(-1).name, rows.at(-1).built], ['loc_extra', true])
})
test('scoreLabel', () => {
  assert.equal(scoreLabel({ built: false }), '—')
  assert.equal(scoreLabel({ built: true, model_score: null, simple_score: null }), 'Not scored')
  assert.equal(scoreLabel({ built: true, model_score: 0.41236, simple_score: 0.5, metric: 'log_loss' }), '0.412 vs 0.5 simple (log_loss)')
})
