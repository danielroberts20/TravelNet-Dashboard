// Pure helpers for the ML page's feature-correlation section (tested in tests/js/mlCorrelations.test.mjs).
// Data comes from /api/ml/correlations: { columns, views: { view: [[...row]] }, features, families }.

export const VIEWS = [
  { key: 'day_to_day', label: 'Day to day', hint: 'Each value compared with its own 29-day normal in the same country stay' },
  { key: 'within_country', label: 'Within country', hint: 'Each country\'s average removed' },
  { key: 'raw', label: 'Raw', hint: 'Values as they are, including season and country effects (exploratory)' },
]
export const LAGS = [
  { key: 0, label: 'Same day' },
  { key: 1, label: 'Next day' },
]
export const FDR_Q = 0.05

const POS = [61, 142, 240]   // --accent (blue): moves together
const NEG = [224, 140, 48]   // --orange: moves opposite

export const cellKey = (x, y) => `${x}|${y}`

// rows of arrays → Map "x|y" → object
export function cellsToMap(columns, rows) {
  const m = new Map()
  for (const row of rows || []) {
    const c = {}
    columns.forEach((name, i) => { c[name] = row[i] })
    m.set(cellKey(c.feature_x, c.feature_y), c)
  }
  return m
}

// Same-day cells are stored once per unordered pair; next-day cells are ordered (x today, y tomorrow).
export function getCell(map, x, y, lag) {
  if (!map) return null
  return map.get(cellKey(x, y)) || (lag === 0 ? map.get(cellKey(y, x)) : null) || null
}

export function rho(cell, method) {
  if (!cell) return null
  const v = method === 'pearson' ? cell.pearson_r : cell.spearman_rho
  return v === null || v === undefined ? null : v
}

export function isSignificant(cell, q = FDR_Q) {
  return !!cell && cell.q_value !== null && cell.q_value !== undefined && cell.q_value < q
}

// What a cell should show: 'empty' (no stored pair), 'insufficient' (below the minimum days), 'hidden'
// (filtered out), 'structural' (related by definition, shown greyed) or 'value'.
export function cellState(cell, { method = 'spearman', showStructural = false, significantOnly = false } = {}) {
  if (!cell) return 'empty'
  if (rho(cell, method) === null) return 'insufficient'
  if (cell.structural) return showStructural ? 'structural' : 'hidden'
  if (significantOnly && !isSignificant(cell)) return 'hidden'
  return 'value'
}

export function corrColor(r) {
  if (r === null || r === undefined || Number.isNaN(r)) return null
  const [red, g, b] = r >= 0 ? POS : NEG
  const a = Math.min(1, 0.08 + 0.92 * Math.abs(r))
  return `rgba(${red},${g},${b},${a.toFixed(2)})`
}

export function formatR(v, digits = 2) {
  if (v === null || v === undefined) return '—'
  const s = Math.abs(v).toFixed(digits)
  return v < 0 && Number(s) !== 0 ? `−${s}` : s
}

export function formatQ(q) {
  if (q === null || q === undefined) return '—'
  if (q < 0.001) return '< 0.001'
  return q.toFixed(3)
}

// Features grouped by family (in the run's family order), keeping catalogue order inside a family.
export function orderFeatures(features, families) {
  const rank = new Map((families || []).map((f, i) => [f, i]))
  return [...(features || [])]
    .map((f, i) => ({ f, i }))
    .sort((a, b) => ((rank.get(a.f.family) ?? 99) - (rank.get(b.f.family) ?? 99)) || (a.i - b.i))
    .map(({ f }) => f)
}

export function familyBands(ordered) {
  const bands = []
  ordered.forEach((f, i) => {
    const last = bands[bands.length - 1]
    if (last && last.family === f.family) last.count += 1
    else bands.push({ family: f.family, start: i, count: 1 })
  })
  return bands
}

export const FAMILY_LABEL = {
  activity: 'Activity', training_load: 'Training load', cardio: 'Cardio', overnight: 'Overnight', sleep: 'Sleep',
  movement: 'Movement', spend: 'Spend', weather: 'Weather', media: 'Media', mood: 'Mood',
}

// Lower-case a label for use mid-sentence, but keep acronyms ("HRV", "VO2 max", "UV index").
export function midSentence(label) {
  if (!label) return ''
  const first = label.split(' ')[0]
  return first.length > 1 && first === first.toUpperCase() && /[A-Z]/.test(first) ? label
    : label.charAt(0).toLowerCase() + label.slice(1)
}

// A plain-language sentence for one relationship. Always an association, never a cause.
export function describe(cell, fx, fy, { view = 'day_to_day', lag = 0, method = 'spearman' } = {}) {
  const r = rho(cell, method)
  if (r === null) return null
  const x = midSentence(fx?.label || cell.feature_x)
  const y = midSentence(fy?.label || cell.feature_y)
  const dir = r >= 0 ? 'higher' : 'lower'
  const when = lag === 1 ? 'the next day' : ''
  let s
  if (view === 'day_to_day') {
    s = `On days your ${x} ran above your normal, your ${y}${when ? ' ' + when : ''} tended to run ${dir} than usual`
  } else if (view === 'within_country') {
    s = `Within each country, days with higher ${x} tended to have ${dir} ${y}${when ? ' ' + when : ''}`
  } else {
    s = `Days with higher ${x} tended to have ${dir} ${y}${when ? ' ' + when : ''}`
  }
  const sym = method === 'pearson' ? 'r' : 'ρ'
  const ci = method === 'spearman' && cell.ci_low !== null && cell.ci_low !== undefined
    ? `, 95% CI ${formatR(cell.ci_low)} to ${formatR(cell.ci_high)}` : ''
  return `${s} (${sym} ${formatR(r)}${ci}, ${cell.n} days).`
}

// Strongest robust relationships for the summary list. Same-family pairs (e.g. steps and active energy) are
// left out unless asked for: they are true but unsurprising.
export function strongestRobust(map, featuresByKey, { limit = 10, crossFamilyOnly = true, lag = 0 } = {}) {
  const out = []
  for (const c of map?.values() || []) {
    if (!c.robust || c.structural || c.spearman_rho === null) continue
    if (lag === 1 && c.feature_x === c.feature_y) continue
    const fx = featuresByKey[c.feature_x], fy = featuresByKey[c.feature_y]
    if (!fx || !fy) continue
    if (crossFamilyOnly && fx.family === fy.family) continue
    out.push(c)
  }
  return out.sort((a, b) => Math.abs(b.spearman_rho) - Math.abs(a.spearman_rho)).slice(0, limit)
}

// Scatter scales with a little padding; a degenerate range still gets a usable axis.
export function extent(values, pad = 0.06) {
  const v = values.filter(n => n !== null && n !== undefined && Number.isFinite(n))
  if (!v.length) return [0, 1]
  let lo = Math.min(...v), hi = Math.max(...v)
  if (lo === hi) { lo -= 1; hi += 1 }
  const p = (hi - lo) * pad
  return [lo - p, hi + p]
}

// Least-squares line through the points (for the scatter's trend line); null when it cannot be drawn.
export function fitLine(points) {
  const n = points.length
  if (n < 3) return null
  const mx = points.reduce((s, p) => s + p.x, 0) / n
  const my = points.reduce((s, p) => s + p.y, 0) / n
  let sxx = 0, sxy = 0
  for (const p of points) { sxx += (p.x - mx) ** 2; sxy += (p.x - mx) * (p.y - my) }
  if (sxx === 0) return null
  const slope = sxy / sxx
  return { slope, intercept: my - slope * mx }
}
