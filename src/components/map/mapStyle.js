// Which basemap the Dashboard's maps use. One request per page load for the MapTiler key; without a key
// (or if the request fails) the free OpenFreeMap style is used. Dark by default to match the console.
import { apiJson } from '../../api'

const STYLES = {
  dark:  { maptiler: 'dataviz-dark', free: 'https://tiles.openfreemap.org/styles/dark' },
  light: { maptiler: 'dataviz',      free: 'https://tiles.openfreemap.org/styles/bright' },
}

let keyPromise = null

export function mapStyleUrl(theme = 'dark') {
  if (!keyPromise) keyPromise = apiJson('/api/config/map-key').then(d => d.key || null).catch(() => null)
  const s = STYLES[theme] || STYLES.dark
  return keyPromise.then(key => (key ? `https://api.maptiler.com/maps/${s.maptiler}/style.json?key=${key}` : s.free))
}
