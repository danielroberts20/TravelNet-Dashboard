// The destination profiles card: leg names, number formats and the rows of the side by side table.
export const MEASURES = [
  { key: 'hours_away', name: 'Hours away from base', digits: 1, unit: ' h' },
  { key: 'distance_km', name: 'Distance', digits: 1, unit: ' km' },
  { key: 'places_visited', name: 'Places visited', digits: 0 },
  { key: 'new_places', name: 'New places a day', digits: 1 },
  { key: 'max_km_from_base', name: 'Furthest from base', digits: 1, unit: ' km' },
  { key: 'minutes_walking', name: 'Walking', digits: 0, unit: ' min' },
  { key: 'sleep_hours', name: 'Sleep', digits: 1, unit: ' h' },
  { key: 'mood', name: 'Mood (-1 to 1)', digits: 2 },
  { key: 'steps', name: 'Steps', digits: 0 },
  { key: 'active_kcal', name: 'Active energy', digits: 0, unit: ' kcal' },
]

export const COSTS = [
  { key: 'groceries', name: 'Groceries' },
  { key: 'eating_out', name: 'Eating out' },
  { key: 'drinks', name: 'Drinks' },
  { key: 'transport', name: 'Transport' },
]

export const number = (v, digits = 0, unit = '') =>
  (v == null ? '—' : `${v.toLocaleString('en-GB', { maximumFractionDigits: digits })}${unit}`)

export const pounds = (v) => (v == null ? '—' : `£${v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)

export const legKey = (country, start) => `${country} ${start}`

export function countryName(code) {
  try {
    return new Intl.DisplayNames(['en-GB'], { type: 'region' }).of(String(code).toUpperCase()) || code
  } catch {
    return code
  }
}

const KIND = { base: ' · base', road: ' · on the road', country: '' }

export const legName = (leg) => `${countryName(leg.country_code)}${KIND[leg.kind] ?? ''}`

/** The latest leg beside the one most like it (or the one before it). `legs` are oldest first. */
export function defaultPair(legs) {
  if (!legs.length) return ['', '']
  const latest = legs[legs.length - 1]
  const alike = latest.closest?.[0]
  const other = alike ? legKey(alike.country_code, alike.start) : legs.length > 1 ? legKey(legs.at(-2).country_code, legs.at(-2).start) : ''
  return [legKey(latest.country_code, latest.start), other]
}

/** [category, a day's spend in each leg] for every category either leg spent in, the largest first. */
export function spendRows(legs) {
  const names = [...new Set(legs.flatMap((l) => Object.keys(l.spend.categories)))]
  const most = (name) => Math.max(...legs.map((l) => l.spend.categories[name] || 0))
  return names.sort((a, b) => most(b) - most(a) || a.localeCompare(b))
    .map((name) => [name, legs.map((l) => (l.spend.per_day == null ? null : l.spend.categories[name] || 0))])
}
