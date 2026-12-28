// The settling in card: labels, number formats and line paths.
export const MEASURES = [
  { key: 'sleep_midpoint', name: 'Sleep midpoint (jet lag)', clock: true },
  { key: 'sleep_hours', name: 'Sleep', digits: 1, unit: ' h' },
  { key: 'resting_hr', name: 'Resting heart rate', digits: 0, unit: ' bpm' },
  { key: 'hrv', name: 'Heart rate variability', digits: 0, unit: ' ms' },
  { key: 'steps', name: 'Steps', digits: 0 },
  { key: 'spend', name: 'Spend, adjusted for cost of living', digits: 0 },
  { key: 'hours_away', name: 'Hours away from base', digits: 1, unit: ' h' },
]

/** A measure's value as text. Sleep midpoint is hours from local midnight, so -1.5 is 22:30. */
export function valueText(measure, v) {
  if (v == null) return '—'
  if (measure.clock) {
    const mins = ((Math.round(v * 60) % 1440) + 1440) % 1440
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
  }
  return `${v.toLocaleString('en-GB', { maximumFractionDigits: measure.digits })}${measure.unit || ''}`
}

/** Days until 90% of the jump after a move has worn off, from the curve's tau. */
export const daysBack = (tau) => (tau == null ? null : Math.max(1, Math.round(tau * Math.LN10)))

export function median(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b)
  if (!v.length) return null
  return (v[Math.floor((v.length - 1) / 2)] + v[Math.ceil((v.length - 1) / 2)]) / 2
}

/** [low, high] of every value drawn for a measure, never of zero width. */
export function extent(moves) {
  const all = moves.flatMap((m) => [...m.points, m.usual]).filter((x) => x != null)
  if (!all.length) return [0, 1]
  const low = Math.min(...all), high = Math.max(...all)
  return high > low ? [low, high] : [low - 1, high + 1]
}

/** An SVG path over days 0..days-1, broken where a day has no value. */
export function linePath(points, days, [low, high], width, height) {
  let path = '', pen = 'M'
  points.forEach((v, day) => {
    if (v == null) { pen = 'M'; return }
    const x = (day / Math.max(days - 1, 1)) * width
    const y = height - ((v - low) / (high - low)) * height
    path += `${pen}${x.toFixed(1)} ${y.toFixed(1)}`
    pen = 'L'
  })
  return path
}

export const fitted = (move, days) =>
  Array.from({ length: days }, (_, d) => (d < move.points.length ? move.usual + move.jump * Math.exp(-d / move.tau_days) : null))
