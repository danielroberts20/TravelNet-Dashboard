import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react'
import { apiJson } from '../api'
import { onLoginPage } from '../loginRedirect'
import { STORAGE_KEY, validMode, prepareTransitions, formatParts, formatTime, formatRange, formatDay, deviceNote } from '../time'

// Trip time for the whole console: the Local / UTC / Both mode (remembered in this browser) and TravelNet's
// timezone transitions, fetched once per load. Until they arrive (or if the request fails) times show in UTC.
const Ctx = createContext(null)

function storedMode() {
  try { return validMode(window.localStorage.getItem(STORAGE_KEY)) } catch { return 'local' }
}

export function TimeProvider({ children }) {
  const [mode, setModeState] = useState(storedMode)
  const [transitions, setTransitions] = useState([])

  useEffect(() => {
    if (onLoginPage(window.location.pathname)) return undefined   // not signed in yet; the login page reloads the app on success
    let live = true
    apiJson('/api/timezones')
      .then(d => { if (live) setTransitions(prepareTransitions(d?.transitions)) })
      .catch(() => {})
    return () => { live = false }
  }, [])

  const setMode = useCallback(m => {
    const v = validMode(m)
    setModeState(v)
    try { window.localStorage.setItem(STORAGE_KEY, v) } catch { /* private browsing: keep it for this visit */ }
  }, [])

  const value = useMemo(() => ({
    mode, setMode, transitions,
    fmt: (v, opts) => formatTime(v, mode, transitions, opts),
    parts: (v, opts) => formatParts(v, mode, transitions, opts),
    range: (a, b, opts) => formatRange(a, b, mode, transitions, opts),
    day: (v, opts) => formatDay(v, mode, transitions, opts),
    note: deviceNote(transitions),
  }), [mode, setMode, transitions])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// Outside a provider (a test render, say) times still format, in Local mode with no transitions (UTC).
const FALLBACK = {
  mode: 'local', setMode: () => {}, transitions: [], note: null,
  fmt: (v, opts) => formatTime(v, 'local', [], opts),
  parts: (v, opts) => formatParts(v, 'local', [], opts),
  range: (a, b, opts) => formatRange(a, b, 'local', [], opts),
  day: (v, opts) => formatDay(v, 'local', [], opts),
}

export function useTime() { return useContext(Ctx) ?? FALLBACK }
