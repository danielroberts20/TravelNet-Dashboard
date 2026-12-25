// The hover card for a known place on the Location map.
//
// Built from DOM nodes with textContent, never from an HTML string: place.label is user-set and
// place.display_name comes from a third-party geocoder, so either can contain markup (audit SEC-003).
// Pure apart from the `doc` it is given, so it can be tested in Node with a stand-in document.
import { timeSince, appleMapsUrl } from '../utils.js'

// `timeZone` should be the IANA zone of the place the timestamp represents (place.timezone) — without it
// these fall back to the viewer's browser timezone, which is wrong for a place visit timestamp.
export function formatTs(ts, timeZone) {
  const d = typeof ts === 'number' ? new Date(ts * 1000) : new Date(ts)
  const tzOpt = timeZone ? { timeZone } : {}
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false, ...tzOpt })
       + ' ' + d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...tzOpt })
}

export function fmtDuration(mins) {
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

const FONT = '-apple-system,BlinkMacSystemFont,system-ui,sans-serif'

// fmt(value, {tz}) formats a visit time; the Location page passes the trip-time formatter (Local / UTC / Both).
export function buildPlacePopup(place, placeVisits, doc = document, fmt = null) {
  const when = ts => (fmt ? fmt(ts, { tz: place.timezone }) : formatTs(ts, place.timezone))
  const node = (tag, style, text) => {
    const n = doc.createElement(tag)
    if (style) n.style.cssText = style
    if (text != null) n.textContent = String(text)
    return n
  }

  const root = node('div', `font-family:${FONT};font-size:12px`)
  root.appendChild(node('div', 'font-weight:600;color:#111;margin-bottom:2px', place.label || 'Unlabelled place'))

  if (place.display_name) {
    root.appendChild(node('div',
      'color:#888;font-size:10px;margin-bottom:4px;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap',
      place.display_name))
  }

  root.appendChild(node('div', 'color:#666;margin-bottom:2px', `Visits: ${place.visit_count ?? 0}`))
  root.appendChild(node('div', 'color:#666;margin-bottom:2px',
    `Last: ${place.last_visited ? timeSince(place.last_visited) : 'never'}`))

  const coords = node('div', 'font-size:10px')
  const link = doc.createElement('a')
  link.href = appleMapsUrl(place.latitude, place.longitude, place.label)   // https://maps.apple.com/…, label URL-encoded
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  link.title = 'Open in Apple Maps'
  link.style.cssText = 'color:#999;text-decoration:underline dotted'
  link.textContent = `${Number(place.latitude).toFixed(4)}, ${Number(place.longitude).toFixed(4)}`
  coords.appendChild(link)
  root.appendChild(coords)

  if (placeVisits && placeVisits.length > 0) {
    const visits = node('div', 'margin-top:4px;border-top:1px solid #eee;padding-top:4px')
    for (const v of placeVisits) {
      const arr = when(v.arrived_at)
      const dep = v.departed_at ? when(v.departed_at) : 'ongoing'
      visits.appendChild(node('div', 'color:#555;font-size:10px;margin-bottom:1px',
        `${arr} → ${dep} (${fmtDuration(v.duration_mins)})`))
    }
    root.appendChild(visits)
  }
  return root
}
