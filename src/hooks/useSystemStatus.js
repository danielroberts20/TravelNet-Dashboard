import { useState, useEffect } from 'react'
import { apiJson } from '../api'

/** The "System OK?" read, refreshed every minute. null until it loads, and when the backend cannot be reached. */
export function useSystemStatus() {
  const [status, setStatus] = useState(null)

  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const d = await apiJson('/api/system-status')
        if (alive) setStatus(d.error ? null : d)
      } catch (_) {
        if (alive) setStatus(null)
      }
    }
    load()
    const id = setInterval(load, 60000)
    return () => { alive = false; clearInterval(id) }
  }, [])

  return status
}
