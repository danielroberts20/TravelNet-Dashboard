// Which sub-places a visit went to. Rows come from automatic attribution (from the GPS track), from a
// merge (the old place this visit used to belong to) or from you. Loaded only when opened, so a place
// with hundreds of visits does not fire hundreds of requests.
import { useEffect, useState } from 'react'
import { apiFetch } from '../../api'
import { useTime } from '../../contexts/TimeContext'

const SOURCE = { auto: 'auto', merge: 'merged', manual: 'you' }
const errText = (d) => d?.detail?.message ?? (typeof d?.detail === 'string' ? d.detail : null) ?? d?.error ?? 'Failed'

export function VisitSubPlaces({ visit, subs, timezone, showToast }) {
  const { range } = useTime()
  const [rows, setRows] = useState(null)
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    apiFetch(`/api/places/visits/${visit.id}/sub-places`)
      .then(r => r.ok ? r.json() : { sub_places: [] })
      .then(d => live && setRows(d.sub_places))
      .catch(() => live && setRows([]))
    return () => { live = false }
  }, [visit.id])

  async function add() {
    if (!pick) return
    setBusy(true)
    try {
      const resp = await apiFetch(`/api/places/visits/${visit.id}/sub-places`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sub_place_id: Number(pick) }),
      })
      const d = await resp.json().catch(() => ({}))
      if (!resp.ok) { showToast(`✗ ${errText(d)}`, 'var(--red)'); return }
      setRows(rs => [...(rs ?? []), d]); setPick('')
    } finally {
      setBusy(false)
    }
  }

  async function remove(row) {
    setBusy(true)
    try {
      const resp = await apiFetch(`/api/places/visits/${visit.id}/sub-places/${row.id}`, { method: 'DELETE' })
      if (!resp.ok) { showToast(`✗ ${errText(await resp.json().catch(() => ({})))}`, 'var(--red)'); return }
      setRows(rs => rs.filter(r => r.id !== row.id))
    } finally {
      setBusy(false)
    }
  }

  if (rows === null) return <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 8 }}>Loading sub-places…</div>
  return (
    <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {rows.length === 0 && <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>No sub-places on this visit.</span>}
      {rows.map(r => (
        <span key={r.id} title={r.arrived_at ? range(r.arrived_at, r.departed_at, { tz: timezone }) : 'whole visit'}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, padding: '3px 4px 3px 8px', borderRadius: 12,
                   border: '1px solid #b78cf2', color: 'var(--text-hi)' }}>
          {r.sub_place_name}
          <span style={{ color: 'var(--text-dim)' }}>{SOURCE[r.source] ?? r.source}{r.duration_mins != null ? ` · ${r.duration_mins}m` : ''}</span>
          <button onClick={() => remove(r)} disabled={busy} aria-label={`Remove ${r.sub_place_name}`}
            style={{ background: 'none', border: 0, color: 'var(--text-dim)', cursor: 'pointer', padding: '0 4px', minWidth: 24, minHeight: 24 }}>×</button>
        </span>
      ))}
      {subs.length > 0 && (
        <span style={{ display: 'inline-flex', gap: 4 }}>
          <select value={pick} onChange={e => setPick(e.target.value)}
            style={{ background: 'var(--bg)', color: 'var(--text-hi)', border: '1px solid var(--border2)', borderRadius: 4, fontSize: 11, padding: '3px 6px', minHeight: 28 }}>
            <option value="">Add a sub-place…</option>
            {subs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button className="btn btn-ghost btn-sm" onClick={add} disabled={!pick || busy} style={{ minHeight: 28 }}>Add</button>
        </span>
      )}
    </div>
  )
}
