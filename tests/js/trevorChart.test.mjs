// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { PALETTE, OTHER_COLOR, showLabel, labelEvery, xKind, formatValue, niceTicks, histogramBins, foldSeries, prepareChart, shortX, barPath, arcPath }
  from '../../src/trevorChart.js'

test('x kinds', () => {
  assert.equal(xKind([{ x: 1 }, { x: 2.5 }]), 'number')
  assert.equal(xKind([{ x: '2026-08-01' }, { x: '2026-08-02 10:00' }]), 'date')
  assert.equal(xKind([{ x: 'food' }, { x: 3 }]), 'category')
})

test('numbers and ticks', () => {
  assert.equal(formatValue(1234), '1,234')
  assert.equal(formatValue(45200), '45.2k')
  assert.equal(formatValue(2_500_000), '2.5M')
  assert.equal(formatValue(0.1234), '0.123')
  assert.deepEqual(niceTicks(0, 97), [0, 20, 40, 60, 80, 100])
  assert.deepEqual(niceTicks(5, 5).length > 1, true)
})

test('histogram bins cover every value once', () => {
  const vs = Array.from({ length: 50 }, (_, i) => i)
  const bins = histogramBins(vs)
  assert.equal(bins.reduce((t, b) => t + b.count, 0), 50)
  assert.ok(bins.length <= 20)
  assert.deepEqual(histogramBins([3, 3]), [{ label: '3', from: 3, to: 3, count: 2 }])
})

test('folding keeps the largest series and sums the rest into Other', () => {
  const pts = ['a', 'b', 'c', 'd', 'e'].flatMap((s, i) => [{ x: 1, y: 10 - i, series: s }, { x: 2, y: 1, series: s }])
  const { points, folded } = foldSeries(pts, 3)
  assert.equal(folded, 3)
  assert.deepEqual(points.filter(p => p.series === 'Other'), [{ x: 1, y: 8 + 7 + 6, series: 'Other' }, { x: 2, y: 3, series: 'Other' }])
})

test('bar chart: categories, colours in fixed order, zero baseline, truncation note', () => {
  const c = prepareChart({ type: 'bar', title: 'Spend', x: 'category', y: 'total', truncated: true,
    points: [{ x: 'food', y: 45 }, { x: 'rent', y: 120 }, { x: 'bad', y: 'n/a' }] })
  assert.deepEqual(c.categories, ['food', 'rent'])
  assert.equal(c.series.length, 1)
  assert.equal(c.series[0].color, PALETTE[0])
  assert.equal(c.yMin, 0)
  assert.match(c.note, /first 200 rows/)
})

test('line chart sorts dates; scatter folds past three series', () => {
  const line = prepareChart({ type: 'line', points: [{ x: '2026-08-03', y: 1 }, { x: '2026-08-01', y: 2 }] })
  assert.deepEqual(line.categories, ['2026-08-01', '2026-08-03'])
  const sc = prepareChart({ type: 'scatter', points: ['a', 'b', 'c', 'd'].map((s, i) => ({ x: i, y: i + 1, series: s })) })
  assert.equal(sc.series.length, 3)
  assert.equal(sc.series.at(-1).name, 'Other')
  assert.equal(sc.series.at(-1).color, OTHER_COLOR)
})

test('pie: positive slices only, largest first, the tail grouped as Other', () => {
  const p = prepareChart({ type: 'pie', points: Array.from({ length: 10 }, (_, i) => ({ x: `s${i}`, y: 10 - i })).concat([{ x: 'neg', y: -5 }]) })
  assert.equal(p.slices.length, 8)
  assert.equal(p.slices[0].label, 's0')
  assert.equal(p.slices.at(-1).label, 'Other')
  assert.ok(Math.abs(p.slices.at(-1).end - Math.PI * 2) < 1e-9)
  assert.equal(prepareChart({ type: 'pie', points: [{ x: 'a', y: -1 }] }), null)
})

test('histogram spec becomes counted bins; nothing drawable gives null', () => {
  const h = prepareChart({ type: 'histogram', y: 'steps', points: [1, 2, 3, 4, 10].map((y, i) => ({ x: i, y })) })
  assert.equal(h.yLabel, 'Count')
  assert.equal([...h.series[0].values.values()].reduce((a, b) => a + b, 0), 5)
  assert.equal(prepareChart({ type: 'bar', points: [] }), null)
  assert.equal(prepareChart(null), null)
})

test('labels and paths', () => {
  assert.equal(shortX('2026-08-01T10:00:00Z', 'date'), '2026-08-01')
  assert.equal(shortX('a very long category name', 'category'), 'a very long c…')
  assert.match(barPath(0, 100, 20, 40), /^M0 100V44Q0 40 4 40H16Q20 40 20 44V100Z$/)
  assert.match(arcPath(50, 50, 40, 25, 0, Math.PI), /^M50\.00 10\.00A40 40 0 0 1 /)
})

test('a scatter keeps every point, even when x values repeat, on a numeric x range', () => {
  const sc = prepareChart({ type: 'scatter', points: Array.from({ length: 25 }, (_, i) => ({ x: 5 + (i % 7) * 0.5, y: 4000 + i * 300 })) })
  assert.equal(sc.series[0].pts.length, 25)
  assert.deepEqual(sc.xRange, [5, 8])
  assert.equal(sc.yMax, 4000 + 24 * 300)
  const bar = prepareChart({ type: 'bar', points: [{ x: 'a', y: 1 }, { x: 'a', y: 2 }] })
  assert.equal(bar.series[0].values.get('a'), 3)      // bars sum repeated x values
})

test('axis labels never crowd the last one in', () => {
  const every = labelEvery(30, 9)                     // 30 dates, room for about 9
  const shown = Array.from({ length: 30 }, (_, i) => i).filter(i => showLabel(i, 30, every))
  assert.ok(shown.every((v, k) => k === 0 || v - shown[k - 1] >= Math.ceil(every * 0.75)))
  assert.ok(showLabel(7, 8, 1))                        // everything fits: all shown
})
