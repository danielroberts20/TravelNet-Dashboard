// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cellsToMap, getCell, cellState, corrColor, formatR, formatQ, orderFeatures, familyBands, midSentence, describe,
  strongestRobust, extent, fitLine, isSignificant,
} from '../../src/mlCorrelations.js'

const COLS = ['feature_x', 'feature_y', 'n', 'n_eff', 'spearman_rho', 'pearson_r', 'ci_low', 'ci_high', 'q_value',
  'split_half_ok', 'structural', 'robust']
const row = (x, y, rho, extra = {}) => {
  const c = { feature_x: x, feature_y: y, n: 120, n_eff: 110, spearman_rho: rho, pearson_r: rho === null ? null : rho - 0.02,
    ci_low: rho === null ? null : rho - 0.15, ci_high: rho === null ? null : rho + 0.15, q_value: 0.001, split_half_ok: 1,
    structural: 0, robust: 1, ...extra }
  return COLS.map(k => c[k])
}
const FEATURES = [
  { key: 'sleep_hours', label: 'Sleep', family: 'sleep' },
  { key: 'avg_hrv_ms', label: 'HRV', family: 'cardio' },
  { key: 'steps', label: 'Steps', family: 'activity' },
  { key: 'distance_km', label: 'Distance', family: 'activity' },
]
const BY_KEY = Object.fromEntries(FEATURES.map(f => [f.key, f]))

test('same-day cells are found either way round, next-day cells only in order', () => {
  const m = cellsToMap(COLS, [row('avg_hrv_ms', 'sleep_hours', 0.4)])
  assert.equal(getCell(m, 'sleep_hours', 'avg_hrv_ms', 0).spearman_rho, 0.4)
  assert.equal(getCell(m, 'avg_hrv_ms', 'sleep_hours', 1).spearman_rho, 0.4)
  assert.equal(getCell(m, 'sleep_hours', 'avg_hrv_ms', 1), null)
  assert.equal(getCell(null, 'a', 'b', 0), null)
})

test('cell states: insufficient, structural, filtered and shown', () => {
  const m = cellsToMap(COLS, [
    row('a', 'b', null), row('c', 'd', 0.9, { structural: 1 }), row('e', 'f', 0.1, { q_value: 0.4, robust: 0 }),
    row('g', 'h', 0.5),
  ])
  assert.equal(cellState(getCell(m, 'a', 'b', 0)), 'insufficient')
  assert.equal(cellState(getCell(m, 'c', 'd', 0)), 'hidden')
  assert.equal(cellState(getCell(m, 'c', 'd', 0), { showStructural: true }), 'structural')
  assert.equal(cellState(getCell(m, 'e', 'f', 0)), 'value')
  assert.equal(cellState(getCell(m, 'e', 'f', 0), { significantOnly: true }), 'hidden')
  assert.equal(cellState(getCell(m, 'g', 'h', 0), { significantOnly: true }), 'value')
  assert.equal(cellState(undefined), 'empty')
  assert.equal(isSignificant({ q_value: null }), false)
})

test('colour is blue for together, orange for opposite, stronger means more opaque', () => {
  assert.match(corrColor(0.5), /^rgba\(61,142,240,/)
  assert.match(corrColor(-0.5), /^rgba\(224,140,48,/)
  const alpha = s => Number(s.match(/,([\d.]+)\)$/)[1])
  assert.ok(alpha(corrColor(0.9)) > alpha(corrColor(0.2)))
  assert.equal(corrColor(null), null)
})

test('number formatting uses a real minus sign and never shows −0.00', () => {
  assert.equal(formatR(-0.333), '−0.33')
  assert.equal(formatR(0.333), '0.33')
  assert.equal(formatR(-0.001), '0.00')
  assert.equal(formatR(null), '—')
  assert.equal(formatQ(0.0001), '< 0.001')
  assert.equal(formatQ(0.0123), '0.012')
})

test('features are grouped by family in the run order, with bands', () => {
  const ordered = orderFeatures(FEATURES, ['activity', 'cardio', 'sleep'])
  assert.deepEqual(ordered.map(f => f.key), ['steps', 'distance_km', 'avg_hrv_ms', 'sleep_hours'])
  assert.deepEqual(familyBands(ordered), [
    { family: 'activity', start: 0, count: 2 }, { family: 'cardio', start: 2, count: 1 }, { family: 'sleep', start: 3, count: 1 }])
})

test('labels keep acronyms mid-sentence', () => {
  assert.equal(midSentence('HRV'), 'HRV')
  assert.equal(midSentence('VO2 max'), 'VO2 max')
  assert.equal(midSentence('Resting heart rate'), 'resting heart rate')
})

test('sentences describe an association in the words of each view', () => {
  const c = cellsToMap(COLS, [row('avg_hrv_ms', 'sleep_hours', 0.33)]).values().next().value
  assert.equal(describe(c, BY_KEY.avg_hrv_ms, BY_KEY.sleep_hours),
    'On days your HRV ran above your normal, your sleep tended to run higher than usual (ρ 0.33, 95% CI 0.18 to 0.48, 120 days).')
  assert.match(describe(c, BY_KEY.avg_hrv_ms, BY_KEY.sleep_hours, { lag: 1 }), /your sleep the next day tended to run/)
  assert.match(describe(c, BY_KEY.avg_hrv_ms, BY_KEY.sleep_hours, { view: 'within_country' }), /^Within each country/)
  assert.match(describe(c, BY_KEY.avg_hrv_ms, BY_KEY.sleep_hours, { method: 'pearson' }), /\(r 0\.31, 120 days\)/)
  const neg = { ...c, spearman_rho: -0.4 }
  assert.match(describe(neg, BY_KEY.avg_hrv_ms, BY_KEY.sleep_hours), /run lower than usual \(ρ −0\.40/)
  assert.doesNotMatch(describe(c, BY_KEY.avg_hrv_ms, BY_KEY.sleep_hours), /caus/)
  assert.equal(describe({ spearman_rho: null }, null, null), null)
})

test('strongest robust list: cross-family by default, never structural or persistence', () => {
  const m = cellsToMap(COLS, [
    row('avg_hrv_ms', 'sleep_hours', 0.33), row('steps', 'distance_km', 0.95, { structural: 1 }),
    row('steps', 'avg_hrv_ms', -0.6), row('sleep_hours', 'steps', 0.2, { robust: 0 }),
    row('steps', 'steps', 0.7), row('distance_km', 'steps', 0.5, { structural: 0 }),
  ])
  assert.deepEqual(strongestRobust(m, BY_KEY).map(c => c.feature_x + '/' + c.feature_y), ['steps/avg_hrv_ms', 'avg_hrv_ms/sleep_hours'])
  assert.ok(strongestRobust(m, BY_KEY, { crossFamilyOnly: false }).some(c => c.feature_x === 'distance_km'))
  assert.ok(!strongestRobust(m, BY_KEY, { crossFamilyOnly: false, lag: 1 }).some(c => c.feature_x === c.feature_y))
})

test('scatter helpers handle flat and empty data', () => {
  assert.deepEqual(extent([]), [0, 1])
  const [lo, hi] = extent([5, 5])
  assert.ok(lo < 5 && hi > 5)
  const line = fitLine([{ x: 0, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 5 }])
  assert.equal(line.slope, 2); assert.equal(line.intercept, 1)
  assert.equal(fitLine([{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 1, y: 3 }]), null)
  assert.equal(fitLine([{ x: 1, y: 1 }]), null)
})
