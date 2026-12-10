// Pure geometry helpers for TravelMap. No MapLibre, no DOM: covered by node:test (tests/js/geo.test.mjs).
// Coordinates follow GeoJSON order ([lon, lat]) unless a name says otherwise.

const R = 6_371_000
const rad = (d) => (d * Math.PI) / 180
const deg = (r) => (r * 180) / Math.PI

/** Great-circle distance in metres between two lat/lon pairs. */
export function haversineM(lat1, lon1, lat2, lon2) {
  const dLat = rad(lat2 - lat1)
  const dLon = rad(lon2 - lon1)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** The point `distM` metres from (lat, lon) along `bearingDeg`. Returns [lon, lat]. */
export function destination(lat, lon, bearingDeg, distM) {
  const d = distM / R
  const b = rad(bearingDeg)
  const p1 = rad(lat)
  const l1 = rad(lon)
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b))
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2))
  return [((deg(l2) + 540) % 360) - 180, deg(p2)]
}

/** A closed ring approximating a circle of `radiusM` metres, as GeoJSON coordinates. */
export function circleRing(lat, lon, radiusM, steps = 64) {
  const ring = []
  for (let i = 0; i < steps; i++) ring.push(destination(lat, lon, (360 * i) / steps, radiusM))
  ring.push(ring[0])
  return ring
}

/** A GeoJSON Polygon feature for a circle, carrying `properties`. */
export function circleFeature(lat, lon, radiusM, properties = {}, steps = 64) {
  return { type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [circleRing(lat, lon, radiusM, steps)] } }
}

/**
 * Chaikin corner cutting: rounds a polyline's corners so GPS tracks look drawn, not ruled.
 * Endpoints are kept so segments still meet stays and each other exactly.
 */
export function chaikin(coords, iterations = 2) {
  let pts = coords
  for (let k = 0; k < iterations && pts.length > 2; k++) {
    const out = [pts[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i]
      const [x1, y1] = pts[i + 1]
      out.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1])
      out.push([0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1])
    }
    out.push(pts[pts.length - 1])
    pts = out
  }
  return pts
}

/**
 * Index of the screen point nearest (x, y) within maxPx, or -1.
 * `screen` is an array of {x, y} (already projected).
 */
export function nearestIndex(screen, x, y, maxPx = 14) {
  let best = -1
  let bestD = maxPx * maxPx
  for (let i = 0; i < screen.length; i++) {
    const dx = screen[i].x - x
    const dy = screen[i].y - y
    const d = dx * dx + dy * dy
    if (d <= bestD) { bestD = d; best = i }
  }
  return best
}

/**
 * Where a set of points actually was: the mean centre and the radius holding
 * `quantile` of the points (at least `minM`). Points are {latitude, longitude}.
 */
export function spread(points, quantile = 0.8, minM = 25) {
  if (!points.length) return null
  const lat = points.reduce((s, p) => s + p.latitude, 0) / points.length
  const lon = points.reduce((s, p) => s + p.longitude, 0) / points.length
  const d = points.map(p => haversineM(lat, lon, p.latitude, p.longitude)).sort((a, b) => a - b)
  const r = d[Math.min(d.length - 1, Math.floor(quantile * (d.length - 1)))]
  return { latitude: lat, longitude: lon, radius_m: Math.max(minM, Math.round(r)) }
}

/**
 * A circle covering every given circle ({latitude, longitude, radius_m}): centred on the middle
 * of their combined extent, radius rounded up to 10 m. Good enough to suggest a merged place.
 */
export function coverCircle(circles) {
  if (!circles.length) return null
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity
  for (const c of circles) {
    const [, n] = destination(c.latitude, c.longitude, 0, c.radius_m)
    const [, s] = destination(c.latitude, c.longitude, 180, c.radius_m)
    const [e] = destination(c.latitude, c.longitude, 90, c.radius_m)
    const [w] = destination(c.latitude, c.longitude, 270, c.radius_m)
    minLat = Math.min(minLat, s); maxLat = Math.max(maxLat, n)
    minLon = Math.min(minLon, w); maxLon = Math.max(maxLon, e)
  }
  const latitude = (minLat + maxLat) / 2
  const longitude = (minLon + maxLon) / 2
  const r = Math.max(...circles.map(c => haversineM(latitude, longitude, c.latitude, c.longitude) + c.radius_m))
  return { latitude, longitude, radius_m: Math.ceil(r / 10) * 10 }
}

/**
 * Pairs of circles that overlap, with how deep the overlap is in metres
 * (r1 + r2 - distance). Items are {id, latitude, longitude, radius_m}.
 */
export function overlaps(circles) {
  const out = []
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i]
      const b = circles[j]
      const d = haversineM(a.latitude, a.longitude, b.latitude, b.longitude)
      const depth = a.radius_m + b.radius_m - d
      if (depth > 0) out.push({ a: a.id, b: b.id, distance_m: Math.round(d), overlap_m: Math.round(depth) })
    }
  }
  return out.sort((x, y) => y.overlap_m - x.overlap_m)
}

/** The places (with effective radius) whose circle contains the point, nearest first. */
export function placesContaining(places, lat, lon) {
  return places
    .map(p => ({ p, d: haversineM(lat, lon, p.latitude, p.longitude) }))
    .filter(({ p, d }) => d <= (p.effective_radius_m ?? p.radius_m ?? 0))
    .sort((a, b) => a.d - b.d)
    .map(({ p }) => p)
}

/**
 * A sub-place radius for each circle when they become sub-places of one merged place: half the
 * distance to the nearest sibling (so the new sub-places do not overlap), never more than the
 * circle's own radius, kept within [minM, maxM] and rounded down to 5 m. Returns {id: radius_m}.
 */
export function suggestSubRadii(circles, minM = 25, maxM = 500) {
  const out = {}
  for (const c of circles) {
    let nearest = Infinity
    for (const o of circles) {
      if (o.id !== c.id) nearest = Math.min(nearest, haversineM(c.latitude, c.longitude, o.latitude, o.longitude))
    }
    const r = Math.min(c.radius_m, nearest / 2, maxM)
    out[c.id] = Math.max(minM, Math.floor(r / 5) * 5)
  }
  return out
}
