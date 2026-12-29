import { offsetMinutes, validZone, zoneAt, zoneLabel } from './time.js'

// A schedule follows its own timezone (most follow the trip's; a few are fixed, e.g. to Europe/London). When it
// differs from trip time now, say which zone the schedule's clock is in: " (BST)".
export function scheduleZoneNote(tz, transitions, nowMs = Date.now()) {
  if (!tz || !validZone(tz) || !transitions?.length) return ''
  const trip = zoneAt(transitions, nowMs)
  return offsetMinutes(nowMs, tz) === offsetMinutes(nowMs, trip) ? '' : ` (${zoneLabel(tz, nowMs)})`
}
