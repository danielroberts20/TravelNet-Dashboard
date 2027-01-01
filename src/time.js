// Trip time: show each stored time in the trip's timezone at that moment, in UTC, or both.
//
// The zones come from TravelNet's transition_timezone (GET /api/timezones): the zone in force at an instant is the
// one of the latest transition at or before it, and before the first transition it is the first zone. This is the
// same rule as TravelNet's database/journal/timing.py tz_at, so the Dashboard agrees with the Journal's days.
// Display only: nothing stored changes. Pure functions, so node:test covers them (tests/js/time.test.mjs).

export const MODES = ['local', 'utc', 'both']
export const MODE_LABELS = { local: 'Local', utc: 'UTC', both: 'Both' }
export const STORAGE_KEY = 'tn.timeMode'

export function validMode(m) {
  return MODES.includes(m) ? m : 'local'
}

// ---- parsing stored values -------------------------------------------------------------------------------------

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const NAIVE = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(?:[.,](\d{1,6}))?$/

export function isDateOnly(value) {
  return typeof value === 'string' && DATE_ONLY.test(value.trim())
}

// Milliseconds since the epoch, or null. Numbers below 1e12 are Unix seconds. A string without a zone ("2026-12-06
// 05:00:00", the logging and SQLite style) is UTC: every time TravelNet stores is UTC. A plain date has no instant
// and returns null: callers show it as it is (a trip-local day stays that day).
export function parseStored(value) {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  if (typeof value === 'number') return Number.isFinite(value) ? (value < 1e12 ? value * 1000 : value) : null
  if (typeof value !== 'string') return null
  const s = value.trim()
  if (DATE_ONLY.test(s)) return null
  const naive = s.match(NAIVE)
  if (naive) {
    const ms = (naive[3] || '').padEnd(3, '0').slice(0, 3)
    const t = Date.parse(`${naive[1]}T${naive[2].length === 5 ? naive[2] + ':00' : naive[2]}.${ms}Z`)
    return Number.isNaN(t) ? null : t
  }
  const t = Date.parse(s)
  return Number.isNaN(t) ? null : t
}

// ---- weekdays ---------------------------------------------------------------------------------------------------

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "Sun 12 Jul" from a value that starts "2026-07-12" (the date as written, no zone conversion), with the year only
// when it is not this year. Anything else comes back unchanged.
export function dayLabel(value, thisYear = new Date().getFullYear()) {
  const text = String(value ?? '')
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return text
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return text
  return `${DAYS[date.getUTCDay()]} ${d} ${MONTHS[mo - 1]}${y === thisYear ? '' : ' ' + y}`
}

// Dates inside a sentence TravelNet wrote ("2026-07-12" or "12 Jul 2026"), each given its weekday. Dates that are
// part of a longer token (an id, a link, a full timestamp) are left alone.
const IN_TEXT = new RegExp(`(?<![\\w/=:-])(?:(\\d{4}-\\d{2}-\\d{2})(?![\\w/:-])|(\\d{1,2}) (${MONTHS.join('|')}) (\\d{4})(?!\\d))`, 'g')
export function withWeekdays(text, thisYear = new Date().getFullYear()) {
  if (typeof text !== 'string') return text
  return text.replace(IN_TEXT, (all, iso, d, mon, y) =>
    dayLabel(iso || `${y}-${String(MONTHS.indexOf(mon) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`, thisYear))
}

// ---- which zone ------------------------------------------------------------------------------------------------

// [{from, tz}] from the API -> [{at: ms, tz}] sorted, with unusable rows dropped.
export function prepareTransitions(rows) {
  return (rows || [])
    .map(r => ({ at: parseStored(r.from), tz: r.tz }))
    .filter(r => r.at !== null && validZone(r.tz))
    .sort((a, b) => a.at - b.at)
}

const _zoneOk = new Map()
export function validZone(tz) {
  if (typeof tz !== 'string' || !tz) return false
  if (!_zoneOk.has(tz)) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); _zoneOk.set(tz, true) }
    catch { _zoneOk.set(tz, false) }
  }
  return _zoneOk.get(tz)
}

export function zoneAt(transitions, ms) {
  if (!transitions || transitions.length === 0) return 'UTC'
  let tz = transitions[0].tz
  for (const t of transitions) {
    if (t.at <= ms) tz = t.tz
    else break
  }
  return tz
}

// ---- wall clock and labels -------------------------------------------------------------------------------------

const _fmt = new Map()
function formatter(locale, tz, extra = {}) {
  const key = locale + '|' + tz + '|' + JSON.stringify(extra)
  if (!_fmt.has(key)) {
    _fmt.set(key, new Intl.DateTimeFormat(locale, {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', ...extra,
    }))
  }
  return _fmt.get(key)
}

// {date: 'YYYY-MM-DD', time: 'HH:MM:SS'} for an instant in a zone.
export function wallClock(ms, tz) {
  const p = Object.fromEntries(formatter('en-US', tz).formatToParts(new Date(ms)).map(x => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}` }
}

// Offset in minutes east of UTC.
export function offsetMinutes(ms, tz) {
  const w = wallClock(ms, tz)
  const asUtc = Date.parse(`${w.date}T${w.time}Z`)
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000)
}

export function offsetLabel(minutes) {
  if (minutes === 0) return 'UTC'
  const sign = minutes > 0 ? '+' : '-'
  const a = Math.abs(minutes), h = Math.floor(a / 60), m = a % 60
  return `UTC${sign}${h}${m ? ':' + String(m).padStart(2, '0') : ''}`
}

// Browsers only give a short name like AEDT for some locale and zone pairs, so try a few English locales and keep
// the first real abbreviation; otherwise the offset ("UTC+9").
const LABEL_LOCALES = ['en-US', 'en-GB', 'en-AU', 'en-NZ', 'en-IN']
const ABBREV = /^[A-Z]{2,5}$/
const _labels = new Map()
export function zoneLabel(tz, ms) {
  const off = offsetMinutes(ms, tz)
  if (tz === 'UTC' || tz === 'Etc/UTC') return 'UTC'
  const key = tz + '|' + off
  if (!_labels.has(key)) {
    let label = null
    for (const loc of LABEL_LOCALES) {
      const part = formatter(loc, tz, { timeZoneName: 'short' }).formatToParts(new Date(ms))
        .find(p => p.type === 'timeZoneName')?.value
      if (part && ABBREV.test(part) && (part !== 'GMT' || off === 0)) { label = part; break }
    }
    _labels.set(key, label || offsetLabel(off))
  }
  return _labels.get(key)
}

// ---- formatting ------------------------------------------------------------------------------------------------

// precision: 'minute' (default) or 'second'. Returns {primary, secondary, title}; secondary is the UTC part in
// "both" mode (shown smaller), title is the other clock for a tooltip. Unparseable values come back as they are.
// tz: a known zone for this value (a place's own timezone, a journal day's zone); it wins over the transitions.
export function formatParts(value, mode, transitions, { precision = 'minute', dateless = false, tz: given = null, iso = false, thisYear } = {}) {
  const day = d => (iso ? d : dayLabel(d, thisYear))
  if (isDateOnly(value)) return { primary: day(String(value).trim()), secondary: null, title: null }
  const ms = parseStored(value)
  if (ms === null) return { primary: value == null || value === '' ? '—' : String(value), secondary: null, title: null }
  const cut = t => (precision === 'second' ? t : t.slice(0, 5))
  const tz = given && validZone(given) ? given : zoneAt(transitions, ms)
  const loc = wallClock(ms, tz), utc = wallClock(ms, 'UTC')
  const localText = `${dateless ? '' : day(loc.date) + ' '}${cut(loc.time)} ${zoneLabel(tz, ms)}`
  const utcText = `${dateless ? '' : day(utc.date) + ' '}${cut(utc.time)} UTC`
  const sameAsUtc = offsetMinutes(ms, tz) === 0
  if (validMode(mode) === 'utc') return { primary: utcText, secondary: null, title: sameAsUtc ? null : localText }
  if (validMode(mode) === 'local' || sameAsUtc) return { primary: localText, secondary: null, title: sameAsUtc ? null : utcText }
  // Both: the UTC part drops the date when it is the same day as the local one.
  const utcShort = `${!dateless && utc.date !== loc.date ? day(utc.date) + ' ' : ''}${cut(utc.time)} UTC`
  return { primary: localText, secondary: utcShort, title: null }
}

// The day alone, for a column that shows no time: the trip's local day (the UTC day in UTC mode).
export function formatDay(value, mode, transitions, { tz = null, thisYear } = {}) {
  const ms = parseStored(value)
  if (ms === null) return value == null || value === '' ? '—' : dayLabel(value, thisYear)
  const zone = validMode(mode) === 'utc' ? 'UTC' : (tz && validZone(tz) ? tz : zoneAt(transitions, ms))
  return dayLabel(wallClock(ms, zone).date, thisYear)
}

export function formatTime(value, mode, transitions, opts) {
  const p = formatParts(value, mode, transitions, opts)
  return p.secondary ? `${p.primary} · ${p.secondary}` : p.primary
}

// A log line that starts with "YYYY-MM-DD HH:MM:SS,mmm" (UTC): replace that stamp in the chosen mode, keep the rest.
const LOG_STAMP = /^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2})(?:[.,]\d{1,6})?(Z|\s*UTC)?/
export function relabelLogLine(text, mode, transitions) {
  const m = typeof text === 'string' && text.match(LOG_STAMP)
  if (!m) return text
  return formatTime(m[1], mode, transitions, { precision: 'second', iso: true }) + text.slice(m[0].length)
}

// ---- the device note -------------------------------------------------------------------------------------------

export function deviceZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

// "Trip time AEDT (this device: GMT)" when the viewing device's clock differs from the trip's now, else null.
export function deviceNote(transitions, nowMs = Date.now(), device = deviceZone()) {
  if (!transitions || transitions.length === 0 || !validZone(device)) return null
  const trip = zoneAt(transitions, nowMs)
  if (offsetMinutes(nowMs, trip) === offsetMinutes(nowMs, device)) return null
  return `Trip time ${zoneLabel(trip, nowMs)} (this device: ${zoneLabel(device, nowMs)})`
}

// "start → end" (or "start → Ongoing"); the end drops its date when it is the same local day as the start.
export function formatRange(start, end, mode, transitions, { ongoing = false, tz = null, thisYear } = {}) {
  if (!start) return '—'
  const a = formatTime(start, mode, transitions, { tz, thisYear })
  if (ongoing) return `${a} → Ongoing`
  if (!end) return a
  const sMs = parseStored(start), eMs = parseStored(end)
  let sameDay = false
  if (sMs !== null && eMs !== null) {
    const zone = validMode(mode) === 'utc' ? 'UTC' : (tz && validZone(tz) ? tz : zoneAt(transitions, sMs))
    const endZone = validMode(mode) === 'utc' ? 'UTC' : (tz && validZone(tz) ? tz : zoneAt(transitions, eMs))
    sameDay = zone === endZone && wallClock(sMs, zone).date === wallClock(eMs, zone).date
  }
  return `${a} → ${formatTime(end, mode, transitions, { tz, dateless: sameDay, thisYear })}`
}
