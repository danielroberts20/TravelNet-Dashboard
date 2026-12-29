// Which sub-places a visit went to. Rows come from automatic attribution (from the GPS track), from a
// merge (the old place this visit used to belong to) or from you. Loaded only when opened, so a place
// with hundreds of visits does not fire hundreds of requests.
import { useEffect, useState } from 'react'
import { apiFetch } from '../../api'
import { useTime } from '../../contexts/TimeContext'
import { Button, Field } from '../../ui'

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

  if (rows === null) return <p className="tn-foot">Loading sub-places…</p>
  return (
    <div>
      {rows.length === 0 && <p className="tn-foot">No sub-places on this visit.</p>}
      {rows.map(r => (
        <div key={r.id} className="tn-switch-row" title={r.arrived_at ? range(r.arrived_at, r.departed_at, { tz: timezone }) : 'whole visit'}>
          <span>{r.sub_place_name}{' '}
            <span className="tn-foot">{SOURCE[r.source] ?? r.source}{r.duration_mins != null ? ` · ${r.duration_mins}m` : ''}</span></span>
          <Button kind="plain" onClick={() => remove(r)} disabled={busy} aria-label={`Remove ${r.sub_place_name}`}>Remove</Button>
        </div>
      ))}
      {subs.length > 0 && (
        <div className="tn-toolbar">
          <Field label="Add a sub-place" as="select" value={pick} onChange={e => setPick(e.target.value)}>
            <option value="">Choose…</option>
            {subs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Field>
          <Button kind="tinted" onClick={add} disabled={!pick || busy}>Add</Button>
        </div>
      )}
    </div>
  )
}
