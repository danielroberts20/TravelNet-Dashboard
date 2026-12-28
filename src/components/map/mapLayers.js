// What the shared map shows on top of the basemap: which circles are drawn, the pub/shop name layer and the
// detailed OpenStreetMap view. The choices are per browser.

export const PREF_KEY = 'tn-map-layers'
export const DEFAULT_PREFS = { places: true, subs: true, stays: true, stops: false, names: true, detail: false, allGps: false, coverage: false }
export const CIRCLE_NAMES = { places: 'Place circles', subs: 'Sub-place circles', stays: 'Stay circles', stops: 'Stops' }

// OpenStreetMap's own tiles print building, pub and shop names and house numbers.
export const DETAIL_HOST = 'https://tile.openstreetmap.org'
export const DETAIL_SOURCE = {
  type: 'raster', tiles: [`${DETAIL_HOST}/{z}/{x}/{y}.png`], tileSize: 256, maxzoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
}

export function loadPrefs() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREF_KEY) || '{}')
    return Object.fromEntries(Object.entries(DEFAULT_PREFS)
      .map(([k, v]) => [k, typeof saved?.[k] === 'boolean' ? saved[k] : v]))
  } catch { return { ...DEFAULT_PREFS } }
}

export function savePrefs(prefs) {
  try { window.localStorage.setItem(PREF_KEY, JSON.stringify(prefs)) } catch { /* private browsing: keep it for this visit */ }
}

const whenSelected = (selected, other) => ['case', ['get', 'selected'], selected, other]

/**
 * Apply the choices to a map that already has its layers. A hidden circle keeps a transparent fill, so it can
 * still be clicked, and a selected place's circle always shows. `toggles` lists the circle kinds this map offers
 * a checkbox for: the others are always drawn, so no map can lose circles it cannot bring back.
 */
export function applyPrefs(map, prefs, toggles) {
  const on = k => !toggles.includes(k) || prefs[k]
  const paint = (id, prop, value) => map.setPaintProperty(id, prop, value)
  const show = (id, visible) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none') }

  paint('tm-places-fill', 'fill-opacity', whenSelected(0.16, on('places') ? 0.07 : 0))
  paint('tm-places-line', 'line-opacity', on('places') ? 0.75 : whenSelected(0.75, 0))
  show('tm-place-dots', !on('places'))
  paint('tm-subs-fill', 'fill-opacity', on('subs') ? (prefs.detail ? 0.2 : 0.12) : 0)
  // The detailed view is light, where the pale purple outline is hard to see.
  paint('tm-subs-line', 'line-color', prefs.detail ? '#7c3aed' : '#b78cf2')
  paint('tm-subs-line', 'line-opacity', on('subs') ? 1 : 0)
  paint('tm-stays-fill', 'fill-opacity', on('stays') ? 0.16 : 0)
  paint('tm-stays-line', 'line-opacity', on('stays') ? 0.45 : 0)
  show('tm-detail', prefs.detail)
  show('tm-poi-names', prefs.names && !prefs.detail)   // the detailed view prints its own names
}
