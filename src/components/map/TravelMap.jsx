// TravelMap: the one MapLibre map the Dashboard uses (Location, Places, the Journal day map).
//
// Everything is drawn as GeoJSON layers (no DOM marker per place), so a map with a few hundred places stays
// fast. The parent passes plain data; this component owns the map, its sources and the interactions:
//   - track: moving segments, smoothed, with the time under the cursor (or the finger: tap, or the scrubber)
//   - stays: soft circles where you actually were during a visit
//   - coverage: every grid square ever visited, reloaded for the area in view (off until ticked)
//   - places and sub-places: circles at their true radius, labels from zoom 13 (always for selected ones)
//   - edit: a draggable centre and a radius handle for one circle (place or sub-place)
//   - context menu: right-click, or long-press on touch, with items the parent supplies for that point
// Geometry lives in geo.js so it can be tested without a browser.
import { useEffect, useMemo, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useTime } from '../../contexts/TimeContext'
import { mapStyleUrl } from './mapStyle'
import { chaikin, circleFeature, destination, haversineM, nearestIndex } from './geo'
import { CIRCLE_NAMES, DETAIL_HOST, DETAIL_SOURCE, applyPrefs, loadPrefs, savePrefs } from './mapLayers'
import { COVERAGE_COLOR, DAY_BANDS, coverageOpacity, coverageQuery, formatDay, squareFeatures, squareText } from './coverage'

const EMPTY = { type: 'FeatureCollection', features: [] }
const COLORS = {
  track: '#3d8ef0', trackOld: '#7b6ef0', stay: '#f0b83d', place: '#34c47c', selected: '#3d8ef0',
  sub: '#b78cf2', edit: '#f0b83d', preview: '#e8edf8', point: '#f0b83d',
}
const LONG_PRESS_MS = 550
const NO_TOGGLES = []

const CSS = `
.tm-wrap { position: relative; }
.tm-tip { position: absolute; pointer-events: none; transform: translate(-50%, calc(-100% - 12px)); z-index: 3;
  background: rgba(13,15,20,.92); color: #e8edf8; border: 1px solid #2a3045; border-radius: 5px;
  padding: 3px 7px; font: 12px var(--mono, monospace); white-space: nowrap; }
.tm-menu { position: absolute; z-index: 4; min-width: 170px; background: #141720; border: 1px solid #2a3045;
  border-radius: 6px; padding: 4px; box-shadow: 0 6px 20px rgba(0,0,0,.45); }
.tm-menu button { display: block; width: 100%; text-align: left; background: none; border: 0; color: #c8cfe0;
  font: 12px var(--sans, sans-serif); padding: 9px 10px; border-radius: 4px; cursor: pointer; min-height: 36px; }
.tm-menu button:hover:not(:disabled) { background: rgba(61,142,240,.12); color: #e8edf8; }
.tm-menu button:disabled { color: #5a6480; cursor: default; }
.tm-menu .tm-menu-head { font: 12px var(--mono, monospace); color: #5a6480; padding: 4px 10px 6px; }
.tm-layers { position: absolute; top: 8px; right: 8px; z-index: 2; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.tm-layers > button, .tm-layers-panel { background: rgba(13,15,20,.9); border: 1px solid #2a3045; border-radius: 6px; color: #c8cfe0; font: 12px var(--sans, sans-serif); }
.tm-layers > button { padding: 6px 10px; min-height: 34px; cursor: pointer; }
.tm-layers-panel { padding: 4px 10px; }
.tm-layers-panel label { display: flex; align-items: center; gap: 8px; min-height: 30px; cursor: pointer; white-space: nowrap; }
.tm-cov-key { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 8px 2px 0; font: 12px var(--mono, monospace); color: #5a6480; }
.tm-cov-key span { display: inline-flex; align-items: center; gap: 4px; }
.tm-cov-key i { width: 11px; height: 11px; border-radius: 2px; }
.tm-cov-popup { color: #141720; }
.tm-handle { width: 16px; height: 16px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.5); cursor: grab; }
.tm-pulse { position: relative; width: 20px; height: 20px; pointer-events: none; }
.tm-pulse::before, .tm-pulse::after { content: ''; position: absolute; top: 50%; left: 50%; border-radius: 50%; transform: translate(-50%,-50%); }
.tm-pulse::before { width: 20px; height: 20px; background: rgba(61,142,240,.35); animation: tm-pulse 2s ease-out infinite; }
.tm-pulse::after { width: 12px; height: 12px; background: #3d8ef0; border: 2px solid #fff; }
@keyframes tm-pulse { 0% { transform: translate(-50%,-50%) scale(1); opacity: .8 } 100% { transform: translate(-50%,-50%) scale(1.9); opacity: 0 } }
.tm-scrub { display: flex; align-items: center; gap: 10px; padding: 8px 2px 0; }
.tm-scrub input { flex: 1; accent-color: #3d8ef0; min-height: 32px; }
.tm-scrub span { font: 12px var(--mono, monospace); color: #5a6480; min-width: 110px; text-align: right; }
.maplibregl-popup-content { padding: 10px 12px !important; border-radius: 8px !important; }
@media (max-width: 899px) {
  .tm-layers > button, .tm-layers-panel label, .tm-menu button, .tm-scrub input { min-height: 44px; }
  .tm-wrap .maplibregl-ctrl-group button { width: 44px; height: 44px; }
}
@media (pointer: coarse) { .tm-handle::after { content: ''; position: absolute; inset: -14px; border-radius: 50%; } }
`

const fc = (features) => ({ type: 'FeatureCollection', features })

function labelFont(map) {
  // Use whatever font the basemap already serves glyphs for; a font it lacks makes labels vanish.
  for (const l of map.getStyle()?.layers || []) {
    const f = l.layout?.['text-font']
    if (Array.isArray(f) && typeof f[0] === 'string') return f
  }
  return ['Noto Sans Regular']
}

function addLayers(map) {
  const font = labelFont(map)
  const src = (id, extra = {}) => map.addSource(id, { type: 'geojson', data: EMPTY, ...extra })
  ;['tm-places', 'tm-place-labels', 'tm-subs', 'tm-sub-labels', 'tm-stays', 'tm-track', 'tm-lines', 'tm-raw', 'tm-points', 'tm-hover', 'tm-edit', 'tm-preview']
    .forEach(id => src(id, id === 'tm-track' ? { lineMetrics: true } : {}))

  // Added first: above the basemap, below everything of ours, so our labels win any overlap with these names.
  map.addSource('tm-detail', DETAIL_SOURCE)
  map.addLayer({ id: 'tm-detail', type: 'raster', source: 'tm-detail', layout: { visibility: 'none' },
    paint: { 'raster-brightness-max': 0.85, 'raster-saturation': -0.2 } })
  // Under everything else of ours and under the names, so it reads as a tint on the ground.
  src('tm-coverage')
  map.addLayer({ id: 'tm-coverage-fill', type: 'fill', source: 'tm-coverage',
    paint: { 'fill-color': COVERAGE_COLOR, 'fill-opacity': coverageOpacity } })
  const vector = Object.entries(map.getStyle()?.sources || {}).find(([, v]) => v.type === 'vector')?.[0]
  if (vector) {
    map.addLayer({ id: 'tm-poi-names', type: 'symbol', source: vector, 'source-layer': 'poi', minzoom: 15,
      filter: ['has', 'name'],
      layout: { 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], 'text-font': font,
                'text-size': 10.5, 'text-max-width': 8 },
      paint: { 'text-color': '#a7b0c8', 'text-halo-color': '#0d0f14', 'text-halo-width': 1.4 } })
  }

  map.addLayer({ id: 'tm-places-fill', type: 'fill', source: 'tm-places',
    paint: { 'fill-color': ['case', ['get', 'selected'], COLORS.selected, COLORS.place],
             'fill-opacity': ['case', ['get', 'selected'], 0.16, 0.07] } })
  map.addLayer({ id: 'tm-places-line', type: 'line', source: 'tm-places',
    paint: { 'line-color': ['case', ['get', 'selected'], COLORS.selected, COLORS.place],
             'line-width': ['case', ['get', 'selected'], 2, 1], 'line-opacity': 0.75 } })
  map.addLayer({ id: 'tm-subs-fill', type: 'fill', source: 'tm-subs', paint: { 'fill-color': COLORS.sub, 'fill-opacity': 0.12 } })
  map.addLayer({ id: 'tm-subs-line', type: 'line', source: 'tm-subs',
    paint: { 'line-color': COLORS.sub, 'line-width': 1.5, 'line-dasharray': [2, 1.5] } })
  map.addLayer({ id: 'tm-preview-line', type: 'line', source: 'tm-preview',
    paint: { 'line-color': COLORS.preview, 'line-width': 2, 'line-dasharray': [3, 2] } })
  map.addLayer({ id: 'tm-stays-fill', type: 'fill', source: 'tm-stays', paint: { 'fill-color': COLORS.stay, 'fill-opacity': 0.16 } })
  map.addLayer({ id: 'tm-stays-line', type: 'line', source: 'tm-stays',
    paint: { 'line-color': COLORS.stay, 'line-width': 6, 'line-blur': 5, 'line-opacity': 0.45 } })
  map.addLayer({ id: 'tm-track-casing', type: 'line', source: 'tm-track', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-width': 7, 'line-color': '#0d0f14', 'line-opacity': 0.55, 'line-blur': 2 } })
  map.addLayer({ id: 'tm-track-line', type: 'line', source: 'tm-track', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-width': 3.5, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, COLORS.trackOld, 1, COLORS.track] } })
  // Lines that each carry their own colour, width and opacity (the travel log's journeys, by mode).
  map.addLayer({ id: 'tm-lines', type: 'line', source: 'tm-lines', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ['get', 'opacity'] } })
  map.addLayer({ id: 'tm-raw', type: 'circle', source: 'tm-raw',
    paint: { 'circle-radius': 2.5, 'circle-color': '#e8edf8', 'circle-stroke-width': 1, 'circle-stroke-color': '#0d0f14',
             'circle-stroke-opacity': 0.6 } })
  map.addLayer({ id: 'tm-points', type: 'circle', source: 'tm-points',
    paint: { 'circle-radius': 4.5, 'circle-color': ['coalesce', ['get', 'color'], COLORS.point],
             'circle-stroke-width': 1, 'circle-stroke-color': '#fff' } })
  map.addLayer({ id: 'tm-edit-fill', type: 'fill', source: 'tm-edit', paint: { 'fill-color': COLORS.edit, 'fill-opacity': 0.14 } })
  map.addLayer({ id: 'tm-edit-line', type: 'line', source: 'tm-edit', paint: { 'line-color': COLORS.edit, 'line-width': 2 } })
  map.addLayer({ id: 'tm-hover', type: 'circle', source: 'tm-hover',
    paint: { 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-width': 3, 'circle-stroke-color': COLORS.track } })
  // A centre dot keeps each place findable while its circle is hidden.
  map.addLayer({ id: 'tm-place-dots', type: 'circle', source: 'tm-place-labels', filter: ['!', ['get', 'selected']],
    layout: { visibility: 'none' },
    paint: { 'circle-radius': 4, 'circle-color': COLORS.place, 'circle-stroke-width': 1, 'circle-stroke-color': '#0d0f14' } })
  map.addLayer({ id: 'tm-place-labels', type: 'symbol', source: 'tm-place-labels',
    filter: ['all', ['!=', ['get', 'label'], ''], ['any', ['get', 'selected'], ['>=', ['zoom'], 13]]],
    layout: { 'text-field': ['get', 'label'], 'text-font': font, 'text-size': 11, 'text-offset': [0, -0.2],
              'text-anchor': 'bottom', 'text-max-width': 12, 'text-allow-overlap': false },
    paint: { 'text-color': '#e8edf8', 'text-halo-color': '#0d0f14', 'text-halo-width': 1.4 } })
  map.addLayer({ id: 'tm-point-names', type: 'symbol', source: 'tm-points', filter: ['!=', ['get', 'name'], ''],
    layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 10, 'text-offset': [0, -0.9],
              'text-anchor': 'bottom', 'text-max-width': 12 },
    paint: { 'text-color': '#e8edf8', 'text-halo-color': '#0d0f14', 'text-halo-width': 1.4 } })
  // Last, so a sub-place's name beats its parent's where the two collide.
  map.addLayer({ id: 'tm-sub-labels', type: 'symbol', source: 'tm-sub-labels', minzoom: 15,
    layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 11, 'text-anchor': 'top',
              'text-offset': [0, 0.2], 'text-max-width': 10 },
    paint: { 'text-color': '#d9c2fb', 'text-halo-color': '#0d0f14', 'text-halo-width': 1.4 } })
}

function trackFeatures(segments, smooth) {
  return segments.filter(s => s.length > 1).map(s => {
    const coords = s.map(p => [p.longitude, p.latitude])
    return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: smooth ? chaikin(coords, 2) : coords } }
  })
}

/**
 * @param {object} props
 * @param {Array<Array<{timestamp, latitude, longitude}>>} [props.segments] moving parts of the track
 * @param {Array<{latitude, longitude, radius_m, label?}>} [props.stays]
 * @param {Array<{id?, coords: Array<[lon, lat]>, color, width, opacity}>} [props.lines] drawn in order, last on top
 * @param {(id) => void} [props.onLineClick] told the id of a line that was clicked or tapped
 * @param {Array<{id, latitude, longitude, effective_radius_m, label?, selected?}>} [props.places]
 * @param {Array<{id, latitude, longitude, radius_m, name?}>} [props.subPlaces] named from zoom 15
 * @param {Array<'places'|'subs'|'stays'|'stops'>} [props.toggles] layers to offer in a Layers menu (no menu if empty)
 * @param {(on: boolean) => void} [props.onStops] told whether Stops is ticked; the caller loads and passes the points
 * @param {Array<{latitude, longitude, label?, name?, color?}>} [props.points] label = popup on click, name = always shown
 * @param {Array<[lon, lat]>} [props.rawPoints] every GPS point, as small dots
 * @param {(on: boolean) => void} [props.onAllGps] offers "All GPS points" in Layers and reports its state
 * @param {(query: string) => Promise<{squares, through, error?}>} [props.loadCoverage] offers "Coverage" in Layers
 * @param {{latitude, longitude}} [props.latest] pulsing current position
 * @param {{latitude, longitude, radius_m, onChange: Function}} [props.edit] draggable circle
 * @param {{latitude, longitude, radius_m}} [props.preview] dashed outline (e.g. a merge suggestion)
 * @param {(lngLat: {lat, lng}) => Array<{label, onSelect, disabled?}>} [props.contextMenu]
 * @param {(id) => void} [props.onPlaceClick]
 * @param {(place) => Node} [props.placePopup] DOM content for a place's popup on click
 * @param {Array<[lon, lat]>} [props.fitTo] coordinates to frame; refits when `fitKey` changes
 * @param {(map) => void} [props.onReady] called once with the MapLibre map after its layers exist
 * @param {React.ReactNode} [props.children] overlays (legends), positioned over the map
 */
export default function TravelMap({
  segments = [], lines = NO_TOGGLES, onLineClick = null, stays = [], places = [], subPlaces = [], points = [], latest = null, edit = null, preview = null,
  contextMenu = null, onPlaceClick = null, placePopup = null, fitTo = null, fitKey = null, timeZone = null,
  smooth = true, scrubber = false, height = 300, theme = 'dark', style = {}, maxFitZoom = 16, children = null, onReady = null,
  toggles = NO_TOGGLES, rawPoints = NO_TOGGLES, onAllGps = null, onStops = null, loadCoverage = null,
}) {
  const { fmt } = useTime()
  const wrapRef = useRef(null)
  const elRef = useRef(null)
  const mapRef = useRef(null)
  const [ready, setReady] = useState(false)
  const [tip, setTip] = useState(null)        // {x, y, text}
  const [menu, setMenu] = useState(null)      // {x, y, lngLat, items}
  const [scrub, setScrub] = useState(-1)
  const [prefs, setPrefs] = useState(loadPrefs)
  const [layersOpen, setLayersOpen] = useState(false)
  const [coverage, setCoverage] = useState(null)   // {loading} | {through} | {error}
  const setPref = (key, value) => setPrefs(p => { const next = { ...p, [key]: value }; savePrefs(next); return next })
  const toggleKey = toggles.join(',')
  const stopsOn = toggles.includes('stops') && prefs.stops
  useEffect(() => { onStops?.(stopsOn) }, [stopsOn]) // eslint-disable-line react-hooks/exhaustive-deps

  // Latest props for handlers registered once with the map.
  const live = useRef({})
  live.current = { contextMenu, onPlaceClick, onLineClick, placePopup, places, edit, fmt, timeZone, loadCoverage }

  const flat = useMemo(() => segments.flat().filter(p => p.timestamp), [segments])   // only timed points can show a time
  const flatRef = useRef(flat)
  flatRef.current = flat
  const when = (t) => (live.current.timeZone ? live.current.fmt(t, { tz: live.current.timeZone }) : live.current.fmt(t))

  // ── create the map once ──────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    let map
    mapStyleUrl(theme).then(styleUrl => {
      if (cancelled || !elRef.current) return
      map = new maplibregl.Map({ container: elRef.current, style: styleUrl, center: [0, 20], zoom: 2, attributionControl: false,
        // OpenStreetMap refuses tile requests with no referrer, and the Dashboard's policy sends none off-site.
        transformRequest: url => (url.startsWith(DETAIL_HOST) ? { url, referrerPolicy: 'strict-origin-when-cross-origin' } : undefined) })
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
      mapRef.current = map
      map.on('load', () => { addLayers(map); setReady(true); onReady?.(map) })

      const showAt = (i) => {
        const p = flatRef.current[i]
        if (!p) return
        const pt = map.project([p.longitude, p.latitude])
        setTip({ x: pt.x, y: pt.y, text: when(p.timestamp) })
        map.getSource('tm-hover')?.setData(fc([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.longitude, p.latitude] } }]))
      }
      const clearTip = () => { setTip(null); map.getSource('tm-hover')?.setData(EMPTY) }
      const pick = (e, px) => {
        const pts = flatRef.current
        if (!pts.length) return -1
        return nearestIndex(pts.map(p => map.project([p.longitude, p.latitude])), e.point.x, e.point.y, px)
      }

      let raf = 0
      map.on('mousemove', (e) => {
        if (raf) return
        raf = requestAnimationFrame(() => {
          raf = 0
          const i = pick(e, 12)
          if (i >= 0) { showAt(i); map.getCanvas().style.cursor = 'crosshair' } else { clearTip(); map.getCanvas().style.cursor = '' }
        })
      })
      map.on('mouseout', clearTip)
      map.on('movestart', () => { setMenu(null); setTip(null) })

      map.on('click', (e) => {
        setMenu(null)
        const i = pick(e, 22)              // a finger is less precise than a cursor
        if (i >= 0) showAt(i); else clearTip()
        const stay = map.queryRenderedFeatures(e.point, { layers: ['tm-stays-fill'] })[0]
        if (stay?.properties?.arrived_at) {
          const { label, arrived_at: a, departed_at: d } = stay.properties
          new maplibregl.Popup({ offset: 8 }).setLngLat(e.lngLat)
            .setText(`${label || 'Stay'} · ${when(a)} → ${d ? when(d) : 'now'}`).addTo(map)
          return
        }
        if (i >= 0) return
        const { x, y } = e.point
        const line = map.queryRenderedFeatures([[x - 10, y - 10], [x + 10, y + 10]], { layers: ['tm-lines'] })
          .find(f => f.properties.id)
        if (line && live.current.onLineClick) { live.current.onLineClick(line.properties.id); return }
        const hit = map.queryRenderedFeatures(e.point, { layers: ['tm-places-fill', 'tm-place-labels', 'tm-place-dots'] })[0]
        if (hit) {
          const id = hit.properties.id
          live.current.onPlaceClick?.(id)
          const place = live.current.places.find(p => p.id === id)
          if (place && live.current.placePopup) {
            new maplibregl.Popup({ offset: 8, maxWidth: '260px' }).setLngLat([place.longitude, place.latitude])
              .setDOMContent(live.current.placePopup(place)).addTo(map)
          }
          return
        }
        const square = map.queryRenderedFeatures(e.point, { layers: ['tm-coverage-fill'] })[0]
        if (square) new maplibregl.Popup({ offset: 8, className: 'tm-cov-popup' }).setLngLat(e.lngLat).setText(squareText(square.properties)).addTo(map)
      })

      const openMenu = (point, lngLat) => {
        const items = live.current.contextMenu?.(lngLat) || []
        if (items.length) setMenu({ x: point.x, y: point.y, lngLat, items })
      }
      map.on('contextmenu', (e) => { e.preventDefault(); openMenu(e.point, e.lngLat) })
      let press = null
      map.on('touchstart', (e) => {
        if (e.points?.length !== 1) { press && clearTimeout(press.timer); press = null; return }
        const start = e.point
        const lngLat = e.lngLat
        press = { start, timer: setTimeout(() => { openMenu(start, lngLat); press = null }, LONG_PRESS_MS) }
      })
      map.on('touchmove', (e) => {
        if (press && Math.hypot(e.point.x - press.start.x, e.point.y - press.start.y) > 8) { clearTimeout(press.timer); press = null }
      })
      map.on('touchend', () => { if (press) { clearTimeout(press.timer); press = null } })
    })
    return () => { cancelled = true; map?.remove(); mapRef.current = null; setReady(false) }
  }, [theme]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (ready && mapRef.current) applyPrefs(mapRef.current, prefs, toggles)
  }, [ready, prefs, toggleKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const allGps = !!onAllGps && prefs.allGps
  useEffect(() => { onAllGps?.(allGps) }, [allGps]) // eslint-disable-line react-hooks/exhaustive-deps

  // Coverage: only what is in view is fetched, again after each move. A late answer for an old view is dropped.
  const coverageOn = !!loadCoverage && prefs.coverage
  useEffect(() => {
    const m = mapRef.current
    if (!ready || !m) return undefined
    const src = m.getSource('tm-coverage')
    if (!coverageOn) { src.setData(EMPTY); setCoverage(null); return undefined }
    let latest = 0
    let timer
    const load = () => {
      const mine = ++latest
      setCoverage(c => ({ ...c, loading: true }))
      live.current.loadCoverage(coverageQuery(m.getBounds(), m.getZoom()))
        .then(d => {
          if (mine !== latest) return
          if (d.error) throw new Error(d.error)
          src.setData(fc(squareFeatures(d.squares)))
          setCoverage({ through: d.through })
        })
        .catch(() => { if (mine === latest) setCoverage({ error: true }) })
    }
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 200) }
    load()
    m.on('moveend', later)
    return () => { latest = -1; clearTimeout(timer); m.off('moveend', later) }
  }, [ready, coverageOn])

  // ── data → sources ───────────────────────────────────────────────────────
  useEffect(() => { if (ready) mapRef.current?.getSource('tm-track')?.setData(fc(trackFeatures(segments, smooth))) }, [ready, segments, smooth])
  useEffect(() => {
    if (!ready) return
    mapRef.current?.getSource('tm-lines')?.setData(fc(lines.map(l => ({ type: 'Feature',
      properties: { id: l.id || '', color: l.color, width: l.width, opacity: l.opacity },
      geometry: { type: 'LineString', coordinates: l.coords } }))))
  }, [ready, lines])
  useEffect(() => {
    if (!ready || !mapRef.current) return
    mapRef.current.getSource('tm-raw')?.setData(fc(rawPoints.length
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: rawPoints } }] : []))
  }, [ready, rawPoints])
  useEffect(() => {
    if (!ready || !mapRef.current) return
    mapRef.current.getSource('tm-stays')?.setData(fc(stays.map(s => circleFeature(s.latitude, s.longitude, s.radius_m, { label: s.label || '', arrived_at: s.arrived_at || '', departed_at: s.departed_at || '' }, 48))))
  }, [ready, stays])
  useEffect(() => {
    const m = mapRef.current
    if (!ready || !m) return
    m.getSource('tm-places').setData(fc(places.map(p =>
      circleFeature(p.latitude, p.longitude, p.effective_radius_m ?? p.radius_m, { id: p.id, selected: !!p.selected }))))
    m.getSource('tm-place-labels').setData(fc(places.map(p => ({ type: 'Feature',
      properties: { id: p.id, label: p.label || '', selected: !!p.selected },
      geometry: { type: 'Point', coordinates: [p.longitude, p.latitude] } }))))
  }, [ready, places])
  useEffect(() => {
    if (!ready || !mapRef.current) return
    mapRef.current.getSource('tm-subs')?.setData(fc(subPlaces.filter(s => s.latitude != null)
      .map(s => circleFeature(s.latitude, s.longitude, s.radius_m, { id: s.id }, 40))))
    mapRef.current.getSource('tm-sub-labels')?.setData(fc(subPlaces.filter(s => s.latitude != null && s.name)
      .map(s => ({ type: 'Feature', properties: { id: s.id, name: s.name },
        geometry: { type: 'Point', coordinates: [s.longitude, s.latitude] } }))))
  }, [ready, subPlaces])
  useEffect(() => {
    if (!ready || !mapRef.current) return
    mapRef.current.getSource('tm-points')?.setData(fc(points.map(p => ({ type: 'Feature',
      properties: { label: p.label || '', name: p.name || '', color: p.color || null }, geometry: { type: 'Point', coordinates: [p.longitude, p.latitude] } }))))
  }, [ready, points])
  useEffect(() => {
    if (!ready || !mapRef.current) return
    mapRef.current.getSource('tm-preview')?.setData(preview ? fc([circleFeature(preview.latitude, preview.longitude, preview.radius_m)]) : EMPTY)
  }, [ready, preview])

  // Point labels (photos etc.): click for the label.
  useEffect(() => {
    const m = mapRef.current
    if (!ready || !m) return
    const onClick = (e) => {
      const f = e.features?.[0]
      if (f?.properties?.label) new maplibregl.Popup({ offset: 8 }).setLngLat(f.geometry.coordinates).setText(f.properties.label).addTo(m)
    }
    m.on('click', 'tm-points', onClick)
    return () => m.off('click', 'tm-points', onClick)
  }, [ready])

  // Latest position: a single pulsing marker.
  useEffect(() => {
    if (!ready || !latest || !mapRef.current) return
    const el = document.createElement('div')
    el.className = 'tm-pulse'
    const mk = new maplibregl.Marker({ element: el }).setLngLat([latest.longitude, latest.latitude]).addTo(mapRef.current)
    return () => mk.remove()
  }, [ready, latest?.latitude, latest?.longitude]) // eslint-disable-line react-hooks/exhaustive-deps

  // Edit handles: drag the centre, drag the edge to resize.
  const editKey = edit ? `${edit.latitude},${edit.longitude},${edit.radius_m}` : ''
  useEffect(() => {
    const m = mapRef.current
    if (!ready || !m) return
    const src = m.getSource('tm-edit')
    if (!edit) { src.setData(EMPTY); return }
    let c = { latitude: edit.latitude, longitude: edit.longitude, radius_m: edit.radius_m }
    const draw = () => src.setData(fc([circleFeature(c.latitude, c.longitude, c.radius_m)]))
    const handle = (color, title) => {
      const el = document.createElement('div')
      el.className = 'tm-handle'
      el.style.background = color
      el.title = title
      return el
    }
    const centre = new maplibregl.Marker({ element: handle(COLORS.edit, 'Drag to move the centre'), draggable: true })
      .setLngLat([c.longitude, c.latitude]).addTo(m)
    const edge = new maplibregl.Marker({ element: handle('#fff', 'Drag to change the radius'), draggable: true })
      .setLngLat(destination(c.latitude, c.longitude, 90, c.radius_m)).addTo(m)
    centre.on('drag', () => {
      const ll = centre.getLngLat()
      c = { ...c, latitude: ll.lat, longitude: ll.lng }
      edge.setLngLat(destination(c.latitude, c.longitude, 90, c.radius_m))
      draw()
    })
    edge.on('drag', () => {
      const ll = edge.getLngLat()
      c = { ...c, radius_m: Math.max(5, Math.round(haversineM(c.latitude, c.longitude, ll.lat, ll.lng) / 5) * 5) }
      draw()
    })
    const commit = () => live.current.edit?.onChange?.({ ...c })
    centre.on('dragend', commit)
    edge.on('dragend', () => { edge.setLngLat(destination(c.latitude, c.longitude, 90, c.radius_m)); commit() })
    draw()
    return () => { centre.remove(); edge.remove() }
  }, [ready, editKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Framing.
  useEffect(() => {
    const m = mapRef.current
    if (!ready || !m || !fitTo?.length) return
    if (fitTo.length === 1) { m.jumpTo({ center: fitTo[0], zoom: 15 }); return }
    const b = fitTo.reduce((acc, c) => acc.extend(c), new maplibregl.LngLatBounds(fitTo[0], fitTo[0]))
    m.fitBounds(b, { padding: 50, maxZoom: maxFitZoom, duration: 600 })
  }, [ready, fitKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Escape closes the menu.
  useEffect(() => {
    if (!menu) return
    const onKey = (e) => { if (e.key === 'Escape') setMenu(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu])

  // Scrubber (touch-friendly way to read times along the track).
  useEffect(() => { setScrub(-1) }, [flat])
  useEffect(() => {
    if (!ready || scrub < 0 || !mapRef.current) return
    const p = flat[scrub]
    if (!p) return
    const m = mapRef.current
    const pt = m.project([p.longitude, p.latitude])
    setTip({ x: pt.x, y: pt.y, text: when(p.timestamp) })
    m.getSource('tm-hover').setData(fc([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.longitude, p.latitude] } }]))
  }, [scrub, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={wrapRef} className="tm-wrap" style={{ width: '100%', ...style }}>
      <style>{CSS}</style>
      <div ref={elRef} style={{ height, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border)' }} />
      {children}
      {toggles.length > 0 && (
        <div className="tm-layers">
          <button type="button" aria-expanded={layersOpen} onClick={() => setLayersOpen(o => !o)}>Layers {layersOpen ? '▴' : '▾'}</button>
          {layersOpen && (
            <div className="tm-layers-panel">
              {[...toggles.map(k => [k, CIRCLE_NAMES[k]]), ...(onAllGps ? [['allGps', 'All GPS points']] : []), ...(loadCoverage ? [['coverage', 'Coverage']] : []), ['names', 'Pub and shop names'], ['detail', 'Detailed map (buildings)']]
                .map(([key, label]) => (
                  <label key={key}>
                    <input type="checkbox" checked={key === 'names' && prefs.detail ? true : prefs[key]}
                           disabled={key === 'names' && prefs.detail} onChange={e => setPref(key, e.target.checked)} />
                    {label}
                  </label>
                ))}
            </div>
          )}
        </div>
      )}
      {tip && <div className="tm-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
      {menu && (
        <div className="tm-menu" style={{ left: Math.min(menu.x, (elRef.current?.clientWidth || 300) - 180), top: menu.y }}
             onContextMenu={(e) => e.preventDefault()}>
          <div className="tm-menu-head">{menu.lngLat.lat.toFixed(5)}, {menu.lngLat.lng.toFixed(5)}</div>
          {menu.items.map((it) => (
            <button key={it.label} disabled={it.disabled} title={it.hint || ''}
                    onClick={() => { setMenu(null); it.onSelect(menu.lngLat) }}>{it.label}</button>
          ))}
        </div>
      )}
      {coverageOn && (
        <div className="tm-cov-key">
          <span>Days in a square</span>
          {DAY_BANDS.map(([, opacity, label]) => <span key={label}><i style={{ background: COVERAGE_COLOR, opacity }} />{label}</span>)}
          <span>{coverage?.error ? 'Coverage failed to load' : coverage?.loading ? 'Loading\u2026'
            : coverage?.through ? `up to ${formatDay(coverage.through)}` : 'No coverage yet'}</span>
        </div>
      )}
      {scrubber && flat.length > 1 && (
        <div className="tm-scrub">
          <input type="range" min={0} max={flat.length - 1} value={Math.max(0, scrub)}
                 aria-label="Move along the track" onChange={(e) => setScrub(Number(e.target.value))} />
          <span>{scrub >= 0 ? when(flat[scrub].timestamp) : 'Drag to scrub'}</span>
        </div>
      )}
    </div>
  )
}
