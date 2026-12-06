// Previous / next day in the Journal's day modal (the ‹ › buttons and the ← → keys). Pure, so node:test covers it
// (tests/js/journalNav.test.mjs). The list is the one on screen: the current mode and the "With photos" filter.
import { isTypingTarget } from './photoComment.js'

/** {index, total} of `date` in `list` (index is -1 when the day is not in the list). */
export function dayPosition(list, date) {
  const days = list || []
  return { index: days.findIndex(d => d.date === date), total: days.length }
}

/** The day before (dir = -1) or after (dir = 1) `date` in `list`, or null at either end or when it is not listed. */
export function neighbourDay(list, date, dir) {
  const { index, total } = dayPosition(list, date)
  if (index < 0) return null
  const next = index + (dir < 0 ? -1 : 1)
  return next >= 0 && next < total ? list[next] : null
}

function insideMap(el) {
  return !!(el && typeof el.closest === 'function' && el.closest('.maplibregl-map'))
}

/**
 * What a keydown means for day navigation: 'prev' | 'next' | null. Ignored while typing, with a modifier key, when
 * something else already handled the key (the photo lightbox), and while the day's map has focus (arrows pan it).
 */
export function dayNavKey(e) {
  if (!e || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null
  if (isTypingTarget(e.target) || insideMap(e.target)) return null
  if (e.key === 'ArrowLeft') return 'prev'
  if (e.key === 'ArrowRight') return 'next'
  return null
}
