// The Places list: searching, filtering and sorting, and how a length of time and a distance are worked out.

export function formatDuration(mins) {
  if (mins == null) return null
  if (mins < 60) return `${mins}m`
  if (mins < 1440) {
    const h = Math.floor(mins / 60)
    const m = mins % 60
    return m > 0 ? `${h}h ${m}m` : `${h}h`
  }
  const days = Math.floor(mins / 1440)
  const hours = Math.floor((mins % 1440) / 60)
  return hours > 0 ? `${days}d ${hours}h` : `${days}d`
}

export function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6371000, rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

// Sort options. Missing values always sort last.
const byDesc = (get) => (a, b) => {
  const x = get(a), y = get(b)
  if (x == null && y == null) return 0
  if (x == null) return 1
  if (y == null) return -1
  return x < y ? 1 : x > y ? -1 : 0
}
export const SORTS = {
  recent: { label: 'Last visited', cmp: byDesc((p) => p.last_visited ?? p.first_seen) },
  newest: { label: 'Newest first seen', cmp: byDesc((p) => p.first_seen) },
  oldest: { label: 'Oldest first seen', cmp: (a, b) => (a.first_seen < b.first_seen ? -1 : a.first_seen > b.first_seen ? 1 : 0) },
  visits: { label: 'Most visits', cmp: byDesc((p) => p.visit_count) },
  time: { label: 'Most time spent', cmp: byDesc((p) => p.total_time_mins) },
  name: {
    label: 'Name A–Z',
    cmp: (a, b) => {
      if (!a.label && !b.label) return 0
      if (!a.label) return 1
      if (!b.label) return -1
      return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    },
  },
}

export const FILTERS = [
  { key: 'unlabelledOnly', label: 'Unlabelled', keep: (p) => p.label === null },
  { key: 'noNotes', label: 'No notes', keep: (p) => !p.notes },
  { key: 'hasSubs', label: 'Has sub-places', keep: (p) => (p.sub_place_count ?? 0) > 0 },
  { key: 'subsNoCoords', label: 'Sub-places missing coordinates', keep: (p) => (p.sub_places_missing_coords ?? 0) > 0 },
]

/** The places to list: `on` is the set of filter keys ticked, `query` the search text. */
export function listPlaces(places, { on, query, sort }) {
  const q = query.trim().toLowerCase()
  const keep = FILTERS.filter((f) => on.has(f.key))
  return places
    .filter((p) => keep.every((f) => f.keep(p)))
    .filter((p) => q === '' || [String(p.id), p.label, p.notes, p.display_name, ...(p.sub_place_names ?? [])]
      .some((v) => v && String(v).toLowerCase().includes(q)))
    .sort(SORTS[sort].cmp)
}
