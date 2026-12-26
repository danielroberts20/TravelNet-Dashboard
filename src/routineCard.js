// The words behind the routine and surprise card.
import { pct } from './noveltyCard.js'

export const hourLabel = (h) => `${String(h).padStart(2, '0')}:00`

/** What one hour of the day's chart says when pointed at. */
export function hourTitle(hour) {
  const happened = hour.away == null ? '' : hour.away ? ', you were away' : ', you were at base'
  return `${hourLabel(hour.hour)}: ${pct(hour.chance)} away, simple rule ${pct(hour.simple)}${happened}`
}

/** Which of the two served the latest day. */
export const basisText = (basis) => (basis === 'model'
  ? 'From the model.'
  : 'From the simple rule: the model is not in use for this day (moving, a new base, or not yet trusted).')

/** What one day of the surprise strip says. `label` is the formatted date. */
export function surpriseTitle(day, label) {
  if (day.surprise == null) return `${label}: not scored yet`
  const rank = day.rank == null ? 'too few days to rank it' : `more surprising than ${pct(day.rank)} of days like it`
  return `${label}: ${rank}${day.answer ? ` (you said: ${day.answer})` : ''}`
}

/** A bar's height: the rank once there is one, else nothing to compare against. */
export const barHeight = (day) => (day.rank == null ? 0 : Math.max(day.rank, 0.02))
