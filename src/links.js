// Links to the other consoles. The real build gets them from the server, because the addresses are private; the demo
// build has only its own static Watchdog page. An empty link is not shown.
import { useEffect, useState } from 'react'
import { apiJson } from './api'
import { DEMO, WATCHDOG_URL } from './demo'

export const WATCHDOG_STORAGE_KEY = 'watchdogUrl'   // also read by static/fallback.html, which works without the server

let links = { watchdog: WATCHDOG_URL, prefect: '' }
let request = null

function load() {
  request ??= apiJson('/api/links').then((d) => {
    links = { watchdog: d.watchdog || '', prefect: d.prefect || '' }
    try { localStorage.setItem(WATCHDOG_STORAGE_KEY, links.watchdog) } catch { /* private mode: no offline link */ }
    return links
  }).catch(() => { request = null; return links })
  return request
}

export function useServiceLinks() {
  const [value, setValue] = useState(links)
  useEffect(() => {
    if (DEMO) return undefined
    let live = true
    load().then((l) => { if (live) setValue(l) })
    return () => { live = false }
  }, [])
  return value
}
