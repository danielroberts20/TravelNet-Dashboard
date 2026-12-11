// What the Journal's day view shows, and the checks for changing the days an entry is about. Pure, so it is tested.

/** A day with an entry is "completed": it opens as a full card (photos, map, spending, visits) with no Trevor draft. */
export function dayView(day, detail) {
  const entries = detail?.entries ?? day?.entries ?? []
  return {
    loaded: Boolean(detail),
    completed: entries.length > 0,
    locked: Boolean(detail?.locked ?? day?.locked),
  }
}

/** Whether the "Write about this day" form shows: never on a locked day; on a completed day only once asked for. */
export function formVisible(view, asked) {
  if (!view.loaded || view.locked) return false
  return !view.completed || Boolean(asked)
}

const MAX_DAYS = 14   // the server's limit for one entry (MAX_COVERS_DAYS)

function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
}

/** Fields to send for a date edit (only what changed), or null when nothing did. */
export function dateChange(entry, start, end) {
  const was = [entry.covers_start || entry.local_date, entry.covers_end || entry.covers_start || entry.local_date]
  if (start === was[0] && end === was[1]) return null
  return { covers_start: start, covers_end: end }
}

/** Why a new date range cannot be saved, or null. Mirrors the server so the message comes before the request. */
export function dateProblem(entry, start, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !/^\d{4}-\d{2}-\d{2}$/.test(end || '')) return 'Choose both dates.'
  if (end < start) return 'The last day is before the first day.'
  if (end > entry.local_date) return `An entry cannot be about a day after the day it was written (${entry.local_date}).`
  if (daysBetween(start, end) + 1 > MAX_DAYS) return `An entry can cover at most ${MAX_DAYS} days.`
  return null
}

/** One line saying what the new dates make of the entry, shown before saving. */
export function dateConsequence(entry, start, end) {
  if (start >= entry.local_date) return 'Counts as written at the time.'
  const lag = daysBetween(end, entry.local_date)
  const when = lag === 0 ? 'on the last of those days' : `${lag} day${lag === 1 ? '' : 's'} after the last of them`
  const solo = start === end && lag > 3
  return `A catch-up entry, written ${when}.${solo ? ' A single day written more than 3 days later shows as a weak entry.' : ''}`
}
