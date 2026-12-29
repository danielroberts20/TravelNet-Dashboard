import { useEffect, useRef, useState, useCallback } from 'react'
import { apiJson } from '../api'

/**
 * Load a JSON route now and again every `intervalMs`, pausing while the tab is hidden and catching up when it comes
 * back. Returns { data, error, loading, reload }. A failed refresh keeps the last good data and sets `error`.
 */
export function usePolling(path, intervalMs = 30000) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const alive = useRef(true)
  const latest = useRef(0)      // only the newest request may answer, so a changed path is not overwritten by the old one

  const reload = useCallback(async () => {
    const mine = ++latest.current
    try {
      const d = await apiJson(path)
      if (!alive.current || mine !== latest.current) return
      if (d && d.error) throw new Error(d.error)
      setData(d)
      setError(null)
    } catch (e) {
      if (alive.current && mine === latest.current) setError(e.message)
    } finally {
      if (alive.current) setLoading(false)
    }
  }, [path])

  useEffect(() => {
    alive.current = true
    reload()
    const tick = () => { if (!document.hidden) reload() }
    const id = setInterval(tick, intervalMs)
    document.addEventListener('visibilitychange', tick)
    return () => {
      alive.current = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [reload, intervalMs])

  return { data, error, loading, reload }
}
