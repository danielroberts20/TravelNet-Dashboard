// The day types card: colours, number formats and where each day sits on the map.

// Three colours at most on a scatter (checked for colour blindness on a dark card); the rest are grey.
export const COLOURS = ['#3987e5', '#199e70', '#c98500']
export const OTHER = 'var(--tn-gray)'

const SHARES = /^(away_|novelty$|base_changed$|transit$)/

export function valueText(key, value, single = false) {
  if (value == null) return '—'
  if (single && (key === 'base_changed' || key === 'transit')) return value ? 'yes' : 'no'
  if (SHARES.test(key)) return `${Math.round(value * 100)}%`
  return Math.abs(value) >= 100 ? Math.round(value).toLocaleString('en-GB') : String(Math.round(value * 10) / 10)
}

/** A group's name: the owner's own where they have given one. ``names`` is from ``namesOf``. */
export const groupName = (group, names) => (group == null ? 'No clear group' : names?.get(group) || `Group ${group + 1}`)

export const namesOf = (groups) => new Map(groups.filter((g) => g.name).map((g) => [g.group, g.name]))

/** How often the day landed with its group. A day newer than the last training has none. */
export function sureness(day) {
  if (day.sure == null) return day.group == null ? '' : ' (placed from its nearest days)'
  const share = `${Math.round(day.sure * 100)}%`
  return day.group == null ? ` (the closest was only ${share} sure)` : ` (${share} sure)`
}

/** The three keys with the most days get a colour of their own, in that order. */
export function colourKeys(days, key) {
  const counts = new Map()
  for (const day of days) if (day[key] != null) counts.set(day[key], (counts.get(day[key]) || 0) + 1)
  return [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || String(a).localeCompare(String(b))).slice(0, COLOURS.length)
}

export const colourOf = (keys, value) => COLOURS[keys.indexOf(value)] || OTHER

/** date -> [x, y] inside a width by height box. The map's axes mean nothing, so each is stretched to fit. */
export function positions(days, width, height, pad = 12) {
  const span = (axis) => {
    const values = days.map((d) => d[axis])
    const low = Math.min(...values)
    return [low, Math.max(...values) - low || 1]
  }
  const [x0, dx] = span('x')
  const [y0, dy] = span('y')
  return new Map(days.map((d) => [d.date, [pad + ((d.x - x0) / dx) * (width - 2 * pad), pad + ((d.y - y0) / dy) * (height - 2 * pad)]]))
}
