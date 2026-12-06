import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { apiJson } from '../../api'
import { useTime } from '../../contexts/TimeContext'

const FALLBACK_STYLE = 'https://tiles.openfreemap.org/styles/bright'
const MAPTILER_STYLE = (key) => `https://api.maptiler.com/maps/dataviz/style.json?key=${key}`

let stylePromise = null   // resolved once per page load
function loadStyle() {
  if (!stylePromise) {
    stylePromise = apiJson('/api/config/map-key')
      .then(d => (d.key ? MAPTILER_STYLE(d.key) : FALLBACK_STYLE))
      .catch(() => FALLBACK_STYLE)
  }
  return stylePromise
}

/** Map of one day: the GPS track, known-place visits and geotagged photos. */
export function DayMap({ detail, timeZone }) {
  // The click handler is set once with the map, so it reads the current formatter through a ref.
  const { fmt } = useTime()
  const fmtRef = useRef(fmt)
  fmtRef.current = fmt
  const ref = useRef(null)
  const [style, setStyle] = useState(null)
  const hasTrack = (detail?.track?.length ?? 0) > 1

  useEffect(() => { loadStyle().then(setStyle) }, [])

  useEffect(() => {
    if (!style || !hasTrack || !ref.current) return
    const map = new maplibregl.Map({ container: ref.current, style, center: detail.track[0], zoom: 11, attributionControl: false })
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    const markers = []

    map.on('load', () => {
      map.addSource('track', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: detail.track } } })
      map.addLayer({ id: 'track-casing', type: 'line', source: 'track', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-width': 6, 'line-color': '#ffffff', 'line-opacity': 0.6, 'line-blur': 2 } })
      map.addLayer({ id: 'track-line', type: 'line', source: 'track', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-width': 3.5, 'line-color': '#3d8ef0' } })

      const located = (detail.photos || []).filter(p => p.latitude != null && p.longitude != null)
      const photos = located.map(p => ({ type: 'Feature', properties: { taken_at: p.taken_at }, geometry: { type: 'Point', coordinates: [p.longitude, p.latitude] } }))
      map.addSource('photos', { type: 'geojson', data: { type: 'FeatureCollection', features: photos } })
      map.addLayer({ id: 'photos', type: 'circle', source: 'photos',
        paint: { 'circle-radius': 4, 'circle-color': '#f0b83d', 'circle-stroke-width': 1, 'circle-stroke-color': '#fff' } })

      // One marker per known place (a place visited twice in a day gets one dot), labelled above the dot.
      const seen = new Map()
      for (const v of detail.visits || []) {
        if (v.latitude == null) continue
        const key = `${v.latitude.toFixed(5)},${v.longitude.toFixed(5)}`
        const prev = seen.get(key)
        if (prev) { prev.minutes += v.duration_mins || 0; continue }
        seen.set(key, { v, minutes: v.duration_mins || 0 })
      }
      for (const { v, minutes } of seen.values()) {
        const name = v.label || v.locality || v.city || 'Unlabelled place'
        const el = document.createElement('div')
        el.style.cssText = 'display:flex;flex-direction:column;align-items:center;pointer-events:auto;'
        const tag = document.createElement('div')
        tag.textContent = name
        tag.style.cssText = 'font:600 10px var(--mono, monospace);color:#0d0f14;background:rgba(255,255,255,.92);' +
          'padding:1px 5px;border-radius:3px;margin-bottom:2px;white-space:nowrap;max-width:140px;overflow:hidden;' +
          'text-overflow:ellipsis;box-shadow:0 1px 3px rgba(0,0,0,.35);'
        const dot = document.createElement('div')
        dot.style.cssText = 'width:12px;height:12px;border-radius:50%;background:#34c47c;border:2px solid #fff;'
        el.append(tag, dot)
        markers.push(new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 7] })
          .setLngLat([v.longitude, v.latitude])
          .setPopup(new maplibregl.Popup({ offset: 14 }).setText(`${name}${minutes ? ` · ${minutes} min` : ''}`))
          .addTo(map))
      }

      // Photos: no permanent labels (there can be dozens); click one for when it was taken.
      map.on('click', 'photos', (e) => {
        const f = e.features?.[0]
        if (!f) return
        const when = fmtRef.current(f.properties.taken_at, { tz: timeZone, dateless: true })
        new maplibregl.Popup({ offset: 8 }).setLngLat(f.geometry.coordinates).setText(`Photo · ${when}`).addTo(map)
      })
      map.on('mouseenter', 'photos', () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'photos', () => { map.getCanvas().style.cursor = '' })

      const b = new maplibregl.LngLatBounds()
      detail.track.forEach(c => b.extend(c))
      located.forEach(p => b.extend([p.longitude, p.latitude]))
      map.fitBounds(b, { padding: 40, maxZoom: 15, duration: 0 })
    })

    return () => { markers.forEach(m => m.remove()); map.remove() }
  }, [style, detail, hasTrack])

  if (!hasTrack) {
    return (
      <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-dim)', fontSize: 12 }}>
        No location data for this day
      </div>
    )
  }
  return (
    <div style={{ position: 'relative' }}>
      <div ref={ref} style={{ height: 300, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border)' }} />
      <div style={{ position: 'absolute', left: 8, bottom: 8, zIndex: 2, display: 'flex', gap: 10, fontSize: 10,
        background: 'rgba(13,15,20,.8)', color: '#e8edf8', padding: '4px 8px', borderRadius: 4, fontFamily: 'var(--mono)' }}>
        <span><span style={{ color: '#3d8ef0' }}>━</span> route</span>
        <span><span style={{ color: '#34c47c' }}>●</span> known place</span>
        <span><span style={{ color: '#f0b83d' }}>●</span> photo</span>
      </div>
    </div>
  )
}
