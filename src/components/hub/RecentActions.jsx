import { useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { Card } from '../Card'
import { useToast } from '../Toast'
import { RECENT_STEP, recentUndoText, recentUrl, undoPath } from '../../recentActions'
import { Time } from '../Time'

/**
 * The answers given on one hub's review screens, newest first, with Undo. Closed until asked for. `version` changes
 * whenever an answer is given on the page, so the list reloads; `onUndone(entry)` lets the page reload its own cards.
 */
export default function RecentActions({ domain, version = 0, onUndone }) {
  const [open, setOpen] = useState(false)
  const [limit, setLimit] = useState(RECENT_STEP)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(null)
  const [undone, setUndone] = useState(0)
  const { showToast, Toast } = useToast()

  useEffect(() => {
    if (!open) return undefined
    let stale = false
    apiJson(recentUrl(domain, limit))
      .then((r) => {
        if (r.error || r.detail) throw new Error(r.error || r.detail)
        if (!stale) { setData(r); setError(null) }
      })
      .catch((e) => { if (!stale) setError(e.message) })
    return () => { stale = true }
  }, [open, domain, limit, version, undone])

  const undo = async (entry) => {
    setBusy(`${entry.kind}-${entry.id}`)
    try {
      const r = await apiJson(undoPath(entry), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      const [text, warn] = recentUndoText(entry, r)
      showToast(text, warn ? 'var(--yellow)' : 'var(--green)')
      if (onUndone) await onUndone(entry)
    } catch (e) {
      showToast(`Could not undo: ${e.message}`, 'var(--red)')
    } finally {
      setBusy(null)
      setUndone((n) => n + 1)
    }
  }

  const items = data?.items || []
  return (
    <div style={{ marginTop: 14 }}>
      <button className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} Recent actions
      </button>
      {open && (
        <Card style={{ marginTop: 8 }}>
          {error && <div style={{ color: 'var(--red)' }}>Could not load recent actions: {error}</div>}
          {!data && !error && <div className="dim">Loading…</div>}
          {data && items.length === 0 && <div className="dim">Nothing answered yet.</div>}
          {items.map((entry) => (
            <div key={`${entry.kind}-${entry.id}`} className="rv-recent">
              <div className="rv-recent-text">
                <div>{entry.title}</div>
                <div className="dim">
                  {entry.what}{entry.rule ? ` · by ${entry.rule}` : ''} · <Time value={entry.at} />
                  {entry.note ? ` · ${entry.note}` : ''}
                </div>
              </div>
              {entry.can_undo && (
                <button className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => undo(entry)}>
                  {entry.count > 1 ? 'Undo all' : 'Undo'}
                </button>
              )}
            </div>
          ))}
          {data?.more && (
            <button className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => setLimit((n) => n + RECENT_STEP)}>
              Show more
            </button>
          )}
        </Card>
      )}
      <Toast />
    </div>
  )
}
