// "Add place here" / "Add sub-place here" from a point picked on a TravelMap (right-click or long-press).
// A place is added without opening a visit (you are pointing at a map, not standing there). A sub-place
// goes into the chosen parent place; the parents offered are the places whose radius holds the point.
import { useEffect, useState } from 'react'
import { Modal } from '../Modal'
import { apiFetch } from '../../api'

const input = {
  width: '100%', boxSizing: 'border-box', background: 'var(--bg)', border: '1px solid var(--border2)',
  color: 'var(--text-hi)', borderRadius: 5, padding: '8px 10px', fontSize: 13, minHeight: 40,
}
const lbl = { display: 'block', fontSize: 11, color: 'var(--text-dim)', margin: '10px 0 4px', fontFamily: 'var(--mono)' }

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
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setName(''); setConflict(null); setBusy(false)
    setRadius(target?.kind === 'sub' ? '50' : '200')
    setParent(target?.parents?.[0]?.id ?? '')
  }, [target])

  if (!target) return null
  const isSub = target.kind === 'sub'

  async function submit(force = false) {
    const r = radius === '' ? null : Number(radius)
    setBusy(true)
    try {
      const url = isSub ? `/api/places/${parent}/sub-places` : '/api/places/add-at'
      const body = isSub
        ? { name, latitude: target.latitude, longitude: target.longitude, radius_m: r ?? 50 }
        : { label: name || null, latitude: target.latitude, longitude: target.longitude, radius_m: r, force }
      const resp = await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await resp.json().catch(() => ({}))
      if (resp.status === 409 && !isSub) { setConflict(d.detail); return }
      if (!resp.ok) { showToast?.(`✗ ${errText(d)}`, 'var(--red)'); return }
      showToast?.(isSub ? `✓ Sub-place "${d.name}" added` : `✓ Place "${d.label || 'Unlabelled'}" added`, 'var(--green)')
      onDone?.(d)
      onClose()
    } catch (e) {
      showToast?.(`✗ ${e.message}`, 'var(--red)')
    } finally {
      setBusy(false)
    }
  }

  const where = `${target.latitude.toFixed(5)}, ${target.longitude.toFixed(5)}`
  const valid = isSub ? name.trim() && parent !== '' && Number(radius) >= 5 && Number(radius) <= 500
                      : radius === '' || (Number(radius) >= 25 && Number(radius) <= 3000)
  return (
    <Modal open onClose={onClose} title={isSub ? 'Add sub-place here' : 'Add place here'} width="420px">
      <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--text-dim)' }}>{where}</div>
      {isSub && (
        <>
          <label style={lbl}>Inside place</label>
          <select style={input} value={parent} onChange={e => setParent(e.target.value)}>
            {(target.parents || []).map(p => <option key={p.id} value={p.id}>{p.label || `Place ${p.id}`}</option>)}
          </select>
        </>
      )}
      <label style={lbl}>{isSub ? 'Name' : 'Label (optional)'}</label>
      <input style={input} value={name} autoFocus onChange={e => setName(e.target.value)} placeholder={isSub ? 'Dining hall' : 'Camp'} />
      <label style={lbl}>Radius (m){isSub ? ' · 5 to 500' : ' · 25 to 3000, blank for the default'}</label>
      <input style={input} type="number" inputMode="numeric" value={radius} onChange={e => setRadius(e.target.value)} />
      {conflict && (
        <div style={{ marginTop: 12, fontSize: 12, color: 'var(--yellow)' }}>
          This point is inside “{conflict.label || `Place ${conflict.place_id}`}”. Add a separate place anyway,
          or add a sub-place of it instead.
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn btn-ghost" onClick={onClose} style={{ minHeight: 40 }}>Cancel</button>
        {conflict
          ? <button className="btn" disabled={busy} onClick={() => submit(true)} style={{ minHeight: 40 }}>Add anyway</button>
          : <button className="btn" disabled={busy || !valid} onClick={() => submit(false)} style={{ minHeight: 40 }}>Add</button>}
      </div>
    </Modal>
  )
}
