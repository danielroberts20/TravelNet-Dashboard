// Merge ticked places into one larger place. Each merged place becomes a sub-place of the new one,
// its visits are joined into visits of the new place (back-to-back visits become one), and the old
// places are hidden, not erased. A dry run shows the counts first; Merge only unlocks after a dry run
// of exactly what is on screen.
import { useEffect, useMemo, useState } from 'react'
import TravelMap from '../../components/map/TravelMap'
import { coverCircle, destination, haversineM, suggestSubRadii } from '../../components/map/geo'
import { apiFetch } from '../../api'
import { Button, Check, Field, Sheet } from '../../ui'

const radiusOf = (p) => p.effective_radius_m ?? p.radius_m ?? 500
const nameOf = (p) => p.label || `Place ${p.id}`
const errText = (d) => d?.detail?.message ?? (typeof d?.detail === 'string' ? d.detail : null) ?? d?.error ?? 'Failed'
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
    <Sheet title={`Merge ${places.length} places`} onClose={busy ? () => {} : onClose} wide>
      <p className="tn-foot">
        The white outline is the new place. Drag its centre or edge to fit; the purple circles are the sub-places
        the merged places become.
      </p>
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
      <div className="tn-fields">
        <Field label="New place name" value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. Summer camp" />
        <Field label="Radius (m)" type="number" min={25} max={3000} value={Math.round(circle.radius_m)}
          onChange={e => setCircle(c => ({ ...c, radius_m: Number(e.target.value) || 25 }))} />
      </div>
      {outside.length > 0 && (
        <p className="tn-note tn-tone-orange">
          The centre of {outside.map(c => nameOf(places.find(p => p.id === c.id))).join(', ')} is outside the new radius.
        </p>
      )}

      <p className="tn-note">Sub-place radius for each merged place (m)</p>
      {places.map(p => (
        <Field key={p.id} type="number" min={5} max={500} value={radii[p.id] ?? ''}
          label={`${nameOf(p)} · ${p.visit_count} visit${p.visit_count === 1 ? '' : 's'} · now ${radiusOf(p)} m`}
          onChange={e => setRadii(r => ({ ...r, [p.id]: Number(e.target.value) || 5 }))} />
      ))}

      {s && previewed && (
        <div className="tn-item">
          <p className="tn-headline">Dry run</p>
          <p>{s.places_merged} places become {s.sub_places_created} sub-places; {s.sub_places_moved} existing sub-place{s.sub_places_moved === 1 ? '' : 's'} move across.</p>
          <p>{s.visits_before} visits become {s.visits_after} visits of the new place (back-to-back visits are joined).</p>
          {s.open_visit && <p>You are there now: the open visit carries over.</p>}
          <p className="tn-foot">The old places are hidden and their visits marked as replaced; nothing is erased.</p>
        </div>
      )}
      {error && <p className="tn-note tn-tone-red" role="alert">{error}</p>}

      {previewed && <Check label="Merge these places. There is no undo button yet." checked={understood} onChange={setUnderstood} />}
      <div className="tn-actions">
        <Button kind="tinted" onClick={() => send(true)} disabled={busy || !label.trim()}>
          {busy && !previewed ? 'Checking…' : previewed ? 'Dry run again' : 'Dry run'}
        </Button>
        <Button onClick={() => send(false)} disabled={busy || !previewed || !understood}>
          {busy && previewed ? 'Merging…' : 'Merge'}
        </Button>
        <Button kind="plain" onClick={onClose} disabled={busy}>Cancel</Button>
      </div>
    </Sheet>
  )
}
