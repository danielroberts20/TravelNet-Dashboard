// "Add place here" / "Add sub-place here" from a point picked on a TravelMap (right-click or long-press).
// A place is added without opening a visit (you are pointing at a map, not standing there). A sub-place
// goes into the chosen parent place; the parents offered are the places whose radius holds the point.
import { useEffect, useState } from 'react'
import { apiFetch } from '../../api'
import { Button, Field, Sheet } from '../../ui'

const errText = (d) => d?.detail?.message ?? (typeof d?.detail === 'string' ? d.detail : null) ?? d?.error ?? 'Failed'

/**
 * @param {{kind: 'place'|'sub', latitude, longitude, parents?: Array<{id, label}>} | null} target
 * @param {(result) => void} onDone called with the created place or sub-place
 */
export function AddHereModal({ target, onClose, onDone, showToast }) {
  const [name, setName] = useState('')
  const [radius, setRadius] = useState('')
  const [parent, setParent] = useState('')
  const [conflict, setConflict] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setName(''); setConflict(null); setError(null); setBusy(false)
    setRadius(target?.kind === 'sub' ? '50' : '200')
    setParent(target?.parents?.[0]?.id ?? '')
  }, [target])

  if (!target) return null
  const isSub = target.kind === 'sub'

  async function submit(force = false) {
    const r = radius === '' ? null : Number(radius)
    setBusy(true); setError(null)
    try {
      const url = isSub ? `/api/places/${parent}/sub-places` : '/api/places/add-at'
      const body = isSub
        ? { name, latitude: target.latitude, longitude: target.longitude, radius_m: r ?? 50 }
        : { label: name || null, latitude: target.latitude, longitude: target.longitude, radius_m: r, force }
      const resp = await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await resp.json().catch(() => ({}))
      if (resp.status === 409 && !isSub) { setConflict(d.detail); return }
      if (!resp.ok) { setError(errText(d)); return }
      showToast?.(isSub ? `✓ Sub-place "${d.name}" added` : `✓ Place "${d.label || 'Unlabelled'}" added`, 'var(--green)')
      onDone?.(d)
      onClose()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const valid = isSub ? name.trim() && parent !== '' && Number(radius) >= 5 && Number(radius) <= 500
                      : radius === '' || (Number(radius) >= 25 && Number(radius) <= 3000)
  return (
    <Sheet title={isSub ? 'Add sub-place here' : 'Add place here'} onClose={onClose}>
      <p className="tn-foot">{target.latitude.toFixed(5)}, {target.longitude.toFixed(5)}</p>
      {isSub && (
        <Field label="Inside place" as="select" value={parent} onChange={e => setParent(e.target.value)}>
          {(target.parents || []).map(p => <option key={p.id} value={p.id}>{p.label || `Place ${p.id}`}</option>)}
        </Field>
      )}
      <Field label={isSub ? 'Name' : 'Label (optional)'} value={name} autoFocus onChange={e => setName(e.target.value)}
             placeholder={isSub ? 'Dining hall' : 'Camp'} />
      <Field label={isSub ? 'Radius (m), 5 to 500' : 'Radius (m), 25 to 3000, blank for the default'}
             type="number" inputMode="numeric" value={radius} onChange={e => setRadius(e.target.value)} />
      {conflict && (
        <p className="tn-note tn-tone-orange">
          This point is inside “{conflict.label || `Place ${conflict.place_id}`}”. Add a separate place anyway,
          or add a sub-place of it instead.
        </p>
      )}
      {error && <p className="tn-note tn-tone-red" role="alert">{error}</p>}
      <div className="tn-actions">
        {conflict
          ? <Button disabled={busy} onClick={() => submit(true)}>Add anyway</Button>
          : <Button disabled={busy || !valid} onClick={() => submit(false)}>Add</Button>}
        <Button kind="plain" onClick={onClose}>Cancel</Button>
      </div>
    </Sheet>
  )
}
