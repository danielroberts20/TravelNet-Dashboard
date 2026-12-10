// Merge ticked places into one larger place. Each merged place becomes a sub-place of the new one,
// its visits are joined into visits of the new place (back-to-back visits become one), and the old
// places are hidden, not erased. A dry run shows the counts first; Merge only unlocks after a dry run
// of exactly what is on screen.
import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../../components/Modal'
import TravelMap from '../../components/map/TravelMap'
import { coverCircle, destination, haversineM, suggestSubRadii } from '../../components/map/geo'
import { apiFetch } from '../../api'

const radiusOf = (p) => p.effective_radius_m ?? p.radius_m ?? 500
const nameOf = (p) => p.label || `Place ${p.id}`
const errText = (d) => d?.detail?.message ?? (typeof d?.detail === 'string' ? d.detail : null) ?? d?.error ?? 'Failed'
const input = {
  background: 'var(--bg)', border: '1px solid var(--border2)', color: 'var(--text-hi)', borderRadius: 5,
  padding: '7px 9px', fontSize: 13, minHeight: 36, boxSizing: 'border-box',
}
const lbl = { display: 'block', fontSize: 11, color: 'var(--text-dim)', margin: '12px 0 4px', fontFamily: 'var(--mono)' }

export function MergeModal({ open, places, onClose, onMerged, showToast }) {
  const [label, setLabel] = useState('')
  const [circle, setCircle] = useState(null)
  const [radii, setRadii] = useState({})
  const [preview, setPreview] = useState(null)   // {key, summary}
  const [understood, setUnderstood] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const circles = useMemo(() => places.map(p => ({ id: p.id, latitude: p.latitude, longitude: p.longitude, radius_m: radiusOf(p) })), [places])

  useEffect(() => {
    if (!open) return
    const c = coverCircle(circles)
    setCircle(c ? { ...c, radius_m: Math.min(c.radius_m, 3000) } : null)
    setRadii(suggestSubRadii(circles))
    setLabel(''); setPreview(null); setUnderstood(false); setError(null)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!open || !circle) return null

  const body = (dryRun) => ({
    place_ids: places.map(p => p.id), label: label.trim(),
    latitude: circle.latitude, longitude: circle.longitude, radius_m: Math.round(circle.radius_m),
    sub_place_radii: radii, dry_run: dryRun,
  })
  const key = JSON.stringify(body(true))
  const previewed = preview?.key === key
  const outside = circles.filter(c => haversineM(circle.latitude, circle.longitude, c.latitude, c.longitude) > circle.radius_m)

  async function send(dryRun) {
    setBusy(true); setError(null)
    try {
      const resp = await apiFetch('/api/places/merge', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(dryRun)),
      })
      const d = await resp.json().catch(() => ({}))
      if (!resp.ok) { setError(errText(d)); return }
      if (dryRun) { setPreview({ key, summary: d }); return }
      showToast(`✓ Merged ${d.places_merged} places into “${label.trim()}”`, 'var(--green)')
      onMerged(d)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const s = preview?.summary
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={`Merge ${places.length} places`} width="760px">
      <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 8 }}>
        The white outline is the new place. Drag its centre or edge to fit; the purple circles are the sub-places
        the merged places become.
      </div>
      <TravelMap
        places={places.map(p => ({ ...p, selected: false }))}
        subPlaces={places.map(p => ({ id: p.id, latitude: p.latitude, longitude: p.longitude, radius_m: radii[p.id], name: nameOf(p) }))}
        edit={{ ...circle, onChange: c => setCircle(c) }}
        fitTo={[destination(circle.latitude, circle.longitude, 0, circle.radius_m * 1.15),
                destination(circle.latitude, circle.longitude, 180, circle.radius_m * 1.15),
                destination(circle.latitude, circle.longitude, 90, circle.radius_m * 1.15),
                destination(circle.latitude, circle.longitude, 270, circle.radius_m * 1.15)]}
        fitKey={`merge:${places.map(p => p.id).join(',')}`}
        height="clamp(220px, 36vh, 340px)"
      />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 150px', gap: 10 }}>
        <div>
          <label style={lbl}>New place name</label>
          <input style={{ ...input, width: '100%' }} value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. Summer camp" />
        </div>
        <div>
          <label style={lbl}>Radius (m)</label>
          <input style={{ ...input, width: '100%' }} type="number" min={25} max={3000} value={Math.round(circle.radius_m)}
            onChange={e => setCircle(c => ({ ...c, radius_m: Number(e.target.value) || 25 }))} />
        </div>
      </div>
      {outside.length > 0 && (
        <div style={{ fontSize: 11, color: 'var(--yellow)', marginTop: 6 }}>
          ⚠ The centre of {outside.map(c => nameOf(places.find(p => p.id === c.id))).join(', ')} is outside the new radius.
        </div>
      )}

      <label style={lbl}>Sub-place radius for each merged place (m)</label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {places.map(p => (
          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12 }}>
            <span style={{ flex: 1, color: 'var(--text-hi)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {nameOf(p)} <span style={{ color: 'var(--text-dim)' }}>· {p.visit_count} visit{p.visit_count === 1 ? '' : 's'} · now {radiusOf(p)} m</span>
            </span>
            <input style={{ ...input, width: 90 }} type="number" min={5} max={500} value={radii[p.id] ?? ''}
              onChange={e => setRadii(r => ({ ...r, [p.id]: Number(e.target.value) || 5 }))} />
          </div>
        ))}
      </div>

      {s && previewed && (
        <div style={{ marginTop: 14, border: '1px solid var(--border2)', borderRadius: 6, padding: '10px 12px', fontSize: 12, lineHeight: 1.6 }}>
          <div style={{ color: 'var(--text-hi)', fontWeight: 600 }}>Dry run</div>
          <div>{s.places_merged} places become {s.sub_places_created} sub-places; {s.sub_places_moved} existing sub-place{s.sub_places_moved === 1 ? '' : 's'} move across.</div>
          <div>{s.visits_before} visits become {s.visits_after} visits of the new place (back-to-back visits are joined).</div>
          {s.open_visit && <div>You are there now: the open visit carries over.</div>}
          <div style={{ color: 'var(--text-dim)' }}>The old places are hidden and their visits marked as replaced; nothing is erased.</div>
        </div>
      )}
      {error && <div style={{ color: 'var(--red)', fontSize: 12, marginTop: 10 }}>✗ {error}</div>}

      {previewed && (
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 12, fontSize: 13, cursor: 'pointer' }}>
          <input type="checkbox" checked={understood} onChange={e => setUnderstood(e.target.checked)} style={{ marginTop: 3 }} />
          <span>Merge these places. There is no undo button yet.</span>
        </label>
      )}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn btn-ghost" onClick={onClose} disabled={busy} style={{ minHeight: 40 }}>Cancel</button>
        <button className="btn" onClick={() => send(true)} disabled={busy || !label.trim()} style={{ minHeight: 40 }}>
          {busy && !previewed ? 'Checking…' : previewed ? 'Dry run again' : 'Dry run'}
        </button>
        <button className="btn btn-primary" onClick={() => send(false)} disabled={busy || !previewed || !understood}
          style={{ minHeight: 40, opacity: previewed && understood ? 1 : 0.5 }}>
          {busy && previewed ? 'Merging…' : 'Merge'}
        </button>
      </div>
    </Modal>
  )
}
