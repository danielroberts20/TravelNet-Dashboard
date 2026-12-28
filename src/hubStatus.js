// Pure helpers for the hub pages (kept free of React so node:test can run them).
// What the status cards and "needs attention" say is decided on the server, in status_cards.py.

export const STATUS = { OK: 'ok', WARN: 'warn', BAD: 'bad', UNKNOWN: 'unknown' }

const HOUR = 3600 * 1000
const DAY = 24 * HOUR

/** Whole milliseconds since a timestamp, or null when it is missing or unreadable. */
export function ageMs(ts, now = Date.now()) {
  if (!ts) return null
  const t = typeof ts === 'number' ? ts * 1000 : Date.parse(ts)
  return Number.isNaN(t) ? null : Math.max(0, now - t)
}

/** "5m ago", "3h ago", "2d ago"; "never" when there is no timestamp. */
export function agoLabel(ts, now = Date.now()) {
  const age = ageMs(ts, now)
  if (age == null) return 'never'
  if (age < HOUR) return `${Math.floor(age / 60000)}m ago`
  if (age < DAY) return `${Math.floor(age / HOUR)}h ago`
  return `${Math.floor(age / DAY)}d ago`
}

/** Days until an ISO date-time (negative when past), or null. */
export function daysUntil(ts, now = Date.now()) {
  const t = ts ? Date.parse(ts) : NaN
  return Number.isNaN(t) ? null : Math.ceil((t - now) / DAY)
}

/** ok / warn / bad for how old something is: warn past `warnHours`, bad past `badHours`. */
export function freshness(ts, warnHours, badHours, now = Date.now()) {
  const age = ageMs(ts, now)
  if (age == null) return STATUS.UNKNOWN
  if (age > badHours * HOUR) return STATUS.BAD
  if (age > warnHours * HOUR) return STATUS.WARN
  return STATUS.OK
}

/** "£1,234" style money for GBP figures; other currencies keep their code. */
export function money(n, currency = 'GBP') {
  const v = Number(n)
  if (Number.isNaN(v)) return '—'
  const abs = Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const sign = v < 0 ? '-' : ''
  return currency === 'GBP' ? `${sign}£${abs}` : `${sign}${abs} ${currency}`
}

/** SVG polyline points for a small line chart of `values` inside width x height. */
export function sparkPoints(values, width = 240, height = 48) {
  if (!values || values.length === 0) return ''
  const max = Math.max(...values, 1)
  const step = values.length > 1 ? width / (values.length - 1) : 0
  return values.map((v, i) => `${(i * step).toFixed(1)},${(height - (v / max) * (height - 4) - 2).toFixed(1)}`).join(' ')
}

/** One line for what a name rule would do: "14 rows match (1 flagged as an unusual amount, 2 already named)". */
export function previewLabel(p) {
  if (!p) return ''
  const bits = []
  if (p.unique) bits.push(`${p.unique} flagged as an unusual amount`)
  if (p.already_named) bits.push(`${p.already_named} already named`)
  return `${p.matches} row${p.matches === 1 ? '' : 's'} match` + (bits.length ? ` (${bits.join(', ')})` : '')
}

/** The category hint banner text, or null when there is nothing useful to say. */
export function hintText(item) {
  const h = item && item.hint
  if (!h) return null
  if (h.unique) return 'This merchant has been seen before, but never for an amount like this. It may be a different kind of purchase.'
  const s = h.suggestion
  if (!s) return null
  if (s.category === item.category && s.sub_category === item.sub_category) return null
  const where = s.example ? `${s.example.merchant} (${s.example.amount} ${s.example.currency})` : 'a similar transaction'
  const times = s.count === 1 ? `${where} was` : `${s.count} similar transactions (e.g. ${where}) were`
  return `${times} previously categorised as ${s.category} / ${s.sub_category}. Use the same?`
}

// ---------------------------------------------------------------- Location hub

/** The likely cause of a silence in the data, as a badge colour. */
export function gapVariant(reason) {
  if (reason === 'In flight') return 'blue'
  if (reason === 'Unknown') return 'yellow'
  return 'dim'
}

/** "3h 20m" for a duration in minutes; "—" when missing. */
export function minutesLabel(mins) {
  const n = Number(mins)
  if (!mins && mins !== 0) return '—'
  if (Number.isNaN(n)) return '—'
  if (n < 60) return `${Math.round(n)}m`
  const h = Math.floor(n / 60)
  const m = Math.round(n % 60)
  return m ? `${h}h ${m}m` : `${h}h`
}

// ---------------------------------------------------------------- Health hub

/** "6h 10m" for a number of hours; "—" when missing. */
export function hoursLabel(h) {
  const n = Number(h)
  if (h == null || Number.isNaN(n)) return '—'
  const total = Math.round(n * 60)
  const hh = Math.floor(total / 60)
  const mm = total % 60
  return hh ? (mm ? `${hh}h ${mm}m` : `${hh}h`) : `${mm}m`
}

/** "slightly_pleasant" becomes "Slightly pleasant". */
export function humanize(s) {
  if (!s) return ''
  const t = String(s).replaceAll('_', ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export const SLEEP_ISSUES = { watch_died: 'Watch died mid-sleep', watch_off: 'Watch was taken off' }

/** Points for a line through values that can be negative (mood, from -1 to 1), scaled to fill the box. */
export function signedLinePoints(values, width = 240, height = 48) {
  if (!values || !values.length) return ''
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = hi - lo || 1
  const step = values.length > 1 ? width / (values.length - 1) : 0
  return values.map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - ((v - lo) / span) * (height - 4)).toFixed(1)}`).join(' ')
}
