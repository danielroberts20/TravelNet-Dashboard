// Chart maths for Trevor's charts (create_figure specs), drawn by components/TrevorChart.jsx in plain SVG: no chart
// library in the bundle (Dashboard decision D27). Pure, so node:test covers it (tests/js/trevorChart.test.mjs).
//
// A spec is {type: bar|line|scatter|pie|histogram, title, x, y, series, points: [{x, y, series?}], truncated}.

// The categorical order, dark-mode steps, validated on the Dashboard surface #141720 (lightness band, chroma, CVD
// and normal-vision separation of adjacent pairs, 3:1 contrast). Assigned in this order, never cycled.
export const PALETTE = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767']
export const OTHER_COLOR = '#6b7280'
// Series caps: adjacent marks (bars, lines, pie slices) pass with all eight; marks that can sit next to any other
// (scatter dots) only validate for the first three. Past the cap, the smallest fold into "Other".
const CAPS = { bar: 8, line: 8, pie: 8, scatter: 3, histogram: 1 }

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?/

export function xKind(points) {
  const xs = points.map(p => p.x)
  if (xs.length && xs.every(x => typeof x === 'number' && Number.isFinite(x))) return 'number'
  if (xs.length && xs.every(x => typeof x === 'string' && ISO_DATE.test(x))) return 'date'
  return 'category'
}

export function formatValue(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return String(v ?? '—')
  const a = Math.abs(v)
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M'
  if (a >= 1e4) return (v / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, '') + 'k'
  if (Number.isInteger(v)) return v.toLocaleString('en-GB')
  return v.toLocaleString('en-GB', { maximumFractionDigits: a < 1 ? 3 : 2 })
}

// About `count` round tick values covering [min, max].
export function niceTicks(min, max, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0]
  if (min === max) { const d = Math.abs(min) || 1; min -= d / 2; max += d / 2 }
  const raw = (max - min) / Math.max(1, count)
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag
  const start = Math.floor(min / step) * step, end = Math.ceil(max / step) * step
  const ticks = []
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toFixed(10)))
  return ticks
}

// Sturges bins (at most 20) over the values: [{label, from, to, count}].
export function histogramBins(values) {
  const vs = values.filter(v => typeof v === 'number' && Number.isFinite(v))
  if (!vs.length) return []
  const min = Math.min(...vs), max = Math.max(...vs)
  if (min === max) return [{ label: formatValue(min), from: min, to: max, count: vs.length }]
  const n = Math.min(20, Math.ceil(Math.log2(vs.length)) + 1)
  const ticks = niceTicks(min, max, n)
  const bins = ticks.slice(0, -1).map((from, i) => ({ from, to: ticks[i + 1], count: 0 }))
  for (const v of vs) {
    let i = bins.findIndex(b => v < b.to)
    if (i === -1) i = bins.length - 1
    bins[i].count += 1
  }
  return bins.map(b => ({ ...b, label: `${formatValue(b.from)}–${formatValue(b.to)}` }))
}

function seriesTotals(points) {
  const totals = new Map()
  for (const p of points) {
    const k = p.series == null ? '' : String(p.series)
    totals.set(k, (totals.get(k) || 0) + Math.abs(p.y))
  }
  return totals
}

// Keep the `cap` largest series (by total), fold the rest into "Other" (summed per x).
export function foldSeries(points, cap) {
  const totals = seriesTotals(points)
  const names = [...totals.keys()]
  if (names.length <= cap) return { points, folded: 0 }
  const keep = new Set([...names].sort((a, b) => totals.get(b) - totals.get(a)).slice(0, cap - 1))
  const other = new Map()
  const out = []
  for (const p of points) {
    const k = p.series == null ? '' : String(p.series)
    if (keep.has(k)) out.push(p)
    else other.set(p.x, (other.get(p.x) || 0) + p.y)
  }
  for (const [x, y] of other) out.push({ x, y, series: 'Other' })
  return { points: out, folded: names.length - keep.size }
}

// Normalise a spec into what the component draws:
// {type, title, xLabel, yLabel, xKind, categories, series: [{name, color, values: Map(x -> y)}], slices, bins, yMin,
//  yMax, note}. Returns null when there is nothing to draw.
export function prepareChart(spec) {
  if (!spec || !Array.isArray(spec.points)) return null
  const type = CAPS[spec.type] ? spec.type : 'bar'
  let points = spec.points.filter(p => p && typeof p.y === 'number' && Number.isFinite(p.y) && p.x != null)
  if (!points.length) return null
  const notes = []
  if (spec.truncated) notes.push('Only the first 200 rows are shown.')
  const base = { type, title: String(spec.title || ''), xLabel: String(spec.x || ''), yLabel: String(spec.y || '') }

  if (type === 'histogram') {
    const bins = histogramBins(points.map(p => p.y))
    return { ...base, xLabel: base.yLabel, yLabel: 'Count', xKind: 'category', bins,
             categories: bins.map(b => b.label),
             series: [{ name: base.yLabel || 'Count', color: PALETTE[0], values: new Map(bins.map(b => [b.label, b.count])) }],
             yMin: 0, yMax: Math.max(...bins.map(b => b.count)), note: notes.join(' ') }
  }

  if (type === 'pie') {
    const sums = new Map()
    for (const p of points) if (p.y > 0) sums.set(String(p.x), (sums.get(String(p.x)) || 0) + p.y)
    let entries = [...sums].sort((a, b) => b[1] - a[1])
    if (entries.length > CAPS.pie) {
      const rest = entries.slice(CAPS.pie - 1).reduce((t, [, v]) => t + v, 0)
      notes.push(`${entries.length - (CAPS.pie - 1)} smaller slices are grouped as Other.`)
      entries = [...entries.slice(0, CAPS.pie - 1), ['Other', rest]]
    }
    const total = entries.reduce((t, [, v]) => t + v, 0)
    if (!total) return null
    let a = 0
    const slices = entries.map(([label, value], i) => {
      const start = a; a += (value / total) * Math.PI * 2
      return { label, value, share: value / total, start, end: a, color: label === 'Other' ? OTHER_COLOR : PALETTE[i] }
    })
    return { ...base, xKind: 'category', slices, series: [], categories: [], note: notes.join(' ') }
  }

  const folded = foldSeries(points, CAPS[type])
  points = folded.points
  if (folded.folded) notes.push(`${folded.folded} smaller series are grouped as Other.`)
  const kind = xKind(points)
  const xs = []
  for (const p of points) if (!xs.includes(p.x)) xs.push(p.x)
  if (kind === 'number') xs.sort((a, b) => a - b)
  if (kind === 'date') xs.sort()
  const names = [...seriesTotals(points).keys()]
  const ordered = names.filter(n => n !== 'Other').concat(names.includes('Other') ? ['Other'] : [])
  // Bars and lines show one value per x (repeated x values are summed); a scatter keeps every point (`pts`).
  const series = ordered.map((name, i) => {
    const mine = points.filter(p => (p.series == null ? '' : String(p.series)) === name)
    const values = new Map()
    for (const p of mine) values.set(p.x, (values.get(p.x) || 0) + p.y)
    return { name: name || base.yLabel, color: name === 'Other' ? OTHER_COLOR : PALETTE[i], values,
             pts: mine.map(p => ({ x: p.x, y: p.y })) }
  })
  const ys = type === 'scatter' ? points.map(p => p.y) : series.flatMap(s => [...s.values.values()])
  const xRange = kind === 'number' ? [Math.min(...xs), Math.max(...xs)] : null
  let yMin = Math.min(...ys), yMax = Math.max(...ys)
  if (type === 'bar') { yMin = Math.min(0, yMin); yMax = Math.max(0, yMax) }
  return { ...base, xKind: kind, categories: xs, xRange, series, yMin, yMax, note: notes.join(' ') }
}

// A short x label: dates lose their time, long categories are cut.
export function shortX(x, kind) {
  if (kind === 'number') return formatValue(x)
  const s = String(x)
  if (kind === 'date') return s.slice(0, 10)
  return s.length > 14 ? s.slice(0, 13) + '…' : s
}

// Which category labels to print when there are too many to fit: every nth from the first, plus the last when it
// is far enough from the previous printed one not to overlap it.
export function labelEvery(count, room) {
  return Math.max(1, Math.ceil(count / Math.max(1, room)))
}

export function showLabel(i, count, every) {
  if (i % every === 0) return true
  return i === count - 1 && (count - 1) % every >= Math.ceil(every * 0.75)
}

// SVG path for a donut slice.
export function arcPath(cx, cy, r, inner, start, end) {
  const sweep = end - start
  if (sweep >= Math.PI * 2 - 1e-6) end = start + Math.PI * 2 - 1e-4
  const p = (rad, a) => [cx + rad * Math.sin(a), cy - rad * Math.cos(a)].map(n => n.toFixed(2))
  const large = end - start > Math.PI ? 1 : 0
  const [x1, y1] = p(r, start), [x2, y2] = p(r, end), [x3, y3] = p(inner, end), [x4, y4] = p(inner, start)
  return `M${x1} ${y1}A${r} ${r} 0 ${large} 1 ${x2} ${y2}L${x3} ${y3}A${inner} ${inner} 0 ${large} 0 ${x4} ${y4}Z`
}

// A bar with only its data end rounded (radius r), anchored to the baseline.
export function barPath(x, y0, w, y1, r = 4) {
  const up = y1 <= y0
  const h = Math.abs(y0 - y1)
  const rr = Math.min(r, w / 2, h)
  if (h < 0.5) return `M${x} ${y0}h${w}v0h${-w}Z`
  if (up) return `M${x} ${y0}V${y1 + rr}Q${x} ${y1} ${x + rr} ${y1}H${x + w - rr}Q${x + w} ${y1} ${x + w} ${y1 + rr}V${y0}Z`
  return `M${x} ${y0}V${y1 - rr}Q${x} ${y1} ${x + rr} ${y1}H${x + w - rr}Q${x + w} ${y1} ${x + w} ${y1 - rr}V${y0}Z`
}
