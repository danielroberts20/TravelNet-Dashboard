// The Coverage layer: every grid square ever visited, shaded by the number of days there. No map or browser needed
// here, so it can be tested on its own.

export const COVERAGE_COLOR = '#f26d9b'
export const DAY_BANDS = [   // [from this many days, fill opacity, label in the key]
  [1, 0.3, '1'], [2, 0.5, '2\u20134'], [5, 0.7, '5\u201319'], [20, 0.9, '20+'],
]

/** MapLibre paint value: the fill opacity for a square's day count. */
export const coverageOpacity = ['step', ['get', 'days'], DAY_BANDS[0][1], ...DAY_BANDS.slice(1).flatMap(([from, opacity]) => [from, opacity])]

export function coverageQuery(bounds, zoom) {
  const q = { west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth(), zoom }
  return new URLSearchParams(Object.entries(q).map(([k, v]) => [k, v.toFixed(5)])).toString()
}

/** GeoJSON features from the route's [west, south, east, north, days, first, last] rows. */
export const squareFeatures = (squares = []) => squares.map(([w, s, e, n, days, first, last]) => ({
  type: 'Feature',
  properties: { days, first, last },
  geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
}))

// The dates are already local days, so they are formatted as UTC to stay the same day in every browser.
export const formatDay = (day) => new Date(`${day}T00:00:00Z`)
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export const squareText = ({ days, first, last }) => (days === 1
  ? `1 day \u00b7 ${formatDay(first)}`
  : `${days} days \u00b7 first ${formatDay(first)} \u00b7 last ${formatDay(last)}`)
