// The numbers behind the movement novelty card.
export const SPLIT = [
  { key: 'new', label: 'New', hint: 'not been there before', colour: 'var(--tn-blue)' },
  { key: 'occasional', label: 'Occasional', hint: '1 to 4 earlier days', colour: 'var(--tn-orange)' },
  { key: 'routine', label: 'Routine', hint: '5 or more earlier days', colour: 'var(--tn-green)' },
]

export const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`)

/** What one bar of the strip says when pointed at. `label` is the formatted date. */
export function barTitle(day, label) {
  if (day.new == null) return `${label}: no GPS`
  const simple = day.simple == null ? '' : `, simple method ${pct(day.simple)}`
  return `${label}: ${pct(day.new)} new${simple}${day.warmup ? ' (warm-up)' : ''}`
}

export const stretchName = (s) => s.country || s.country_code || 'Unknown country'
