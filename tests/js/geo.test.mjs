import { test } from 'node:test'
import assert from 'node:assert/strict'
import { haversineM, destination, circleRing, chaikin, nearestIndex, spread, coverCircle, overlaps, placesContaining }
  from '../../src/components/map/geo.js'

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`)

test('haversine: 0.001 deg of latitude is about 111 m', () => {
  near(haversineM(51.5, -0.1, 51.501, -0.1), 111.2, 0.5)
})

test('destination and back agree', () => {
  const [lon, lat] = destination(51.5, -0.1, 90, 500)
  near(haversineM(51.5, -0.1, lat, lon), 500, 0.5)
})

test('circleRing is closed and every vertex sits on the radius', () => {
  const ring = circleRing(-37.8, 145, 250, 32)
  assert.equal(ring.length, 33)
  assert.deepEqual(ring[0], ring[32])
  for (const [lon, lat] of ring) near(haversineM(-37.8, 145, lat, lon), 250, 0.5)
})

test('chaikin keeps endpoints and adds points', () => {
  const out = chaikin([[0, 0], [1, 0], [1, 1]], 2)
  assert.deepEqual(out[0], [0, 0])
  assert.deepEqual(out.at(-1), [1, 1])
  assert.ok(out.length > 3)
  assert.deepEqual(chaikin([[0, 0], [1, 1]]), [[0, 0], [1, 1]])
})

test('nearestIndex respects the pixel limit', () => {
  const s = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 50, y: 50 }]
  assert.equal(nearestIndex(s, 9, 1), 1)
  assert.equal(nearestIndex(s, 30, 30, 5), -1)
})

test('spread: centre and quantile radius, with a floor', () => {
  const pts = [[0, 0], [0.001, 0], [-0.001, 0], [0, 0.001], [0, -0.001]].map(([a, b]) => ({ latitude: 51.5 + a, longitude: -0.1 + b }))
  const s = spread(pts, 0.8, 25)
  near(s.latitude, 51.5, 1e-9)
  assert.ok(s.radius_m >= 60 && s.radius_m <= 112)
  assert.equal(spread([{ latitude: 1, longitude: 1 }]).radius_m, 25)
  assert.equal(spread([]), null)
})

test('coverCircle contains every input circle', () => {
  const cs = [{ latitude: 51.5, longitude: -0.1, radius_m: 100 }, { latitude: 51.503, longitude: -0.1, radius_m: 50 }]
  const c = coverCircle(cs)
  for (const x of cs) assert.ok(haversineM(c.latitude, c.longitude, x.latitude, x.longitude) + x.radius_m <= c.radius_m)
  assert.equal(c.radius_m % 10, 0)
})

test('overlaps finds only intersecting pairs, deepest first', () => {
  const cs = [
    { id: 1, latitude: 51.5, longitude: -0.1, radius_m: 200 },
    { id: 2, latitude: 51.5015, longitude: -0.1, radius_m: 100 },   // ~167 m away: overlaps 1
    { id: 3, latitude: 51.51, longitude: -0.1, radius_m: 50 },      // far away
  ]
  const o = overlaps(cs)
  assert.equal(o.length, 1)
  assert.deepEqual([o[0].a, o[0].b], [1, 2])
  assert.ok(o[0].overlap_m > 100 && o[0].overlap_m < 140)
})

test('placesContaining uses the effective radius, nearest first', () => {
  const ps = [{ id: 1, latitude: 51.5, longitude: -0.1, effective_radius_m: 500 },
              { id: 2, latitude: 51.5009, longitude: -0.1, effective_radius_m: 50 },
              { id: 3, latitude: 51.52, longitude: -0.1, effective_radius_m: 100 }]
  assert.deepEqual(placesContaining(ps, 51.5009, -0.1).map(p => p.id), [2, 1])
})

test('suggestSubRadii keeps siblings apart and within bounds', async () => {
  const { suggestSubRadii, destination } = await import('../../src/components/map/geo.js')
  const [lon2, lat2] = destination(44, -73, 90, 300)
  const [lon3, lat3] = destination(44, -73, 180, 20)
  const r = suggestSubRadii([
    { id: 1, latitude: 44, longitude: -73, radius_m: 500 },
    { id: 2, latitude: lat2, longitude: lon2, radius_m: 100 },
    { id: 3, latitude: lat3, longitude: lon3, radius_m: 500 },
  ])
  assert.equal(r[2], 100)          // own radius is smaller than half the gap
  assert.equal(r[1], 25)           // 20 m from id 3: floor is 25
  assert.equal(r[3], 25)
  assert.deepEqual(suggestSubRadii([{ id: 9, latitude: 0, longitude: 0, radius_m: 900 }]), { 9: 500 })
})
