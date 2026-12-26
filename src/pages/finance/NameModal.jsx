import { useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { Modal } from '../../components/Modal'
import NoteEditor from './NoteEditor'
import { money, previewLabel } from '../../hubStatus'
import { dayLabel } from '../../time'

const send = (path, method, body) => apiJson(path, {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

/**
 * Give a transaction a friendly name and/or a known place and sub-place. The owner chooses whether it applies to this
 * transaction only or becomes a rule for similar ones (same merchant, similar amount). A preview says how many rows a
 * rule would touch before anything is saved.
 *
 * `tx` needs id, source, currency, amount and a merchant or description; display_name / known_place_id /
 * sub_place_id prefill the form for a transaction that already has a name.
 */
export default function NameModal({ tx, places, onClose, onSaved, showToast }) {
  const [name, setName] = useState('')
  const [placeId, setPlaceId] = useState('')
  const [subId, setSubId] = useState('')
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  useEffect(() => {
    if (!tx) return
    setName(tx.display_name || '')
    setPlaceId(tx.known_place_id ? String(tx.known_place_id) : '')
    setSubId(tx.sub_place_id ? String(tx.sub_place_id) : '')
    setErr(null)
    setPreview(null)
    send('/api/finance/aliases/preview', 'POST', { id: tx.id, source: tx.source, currency: tx.currency })
      .then((p) => { if (p.error || p.detail) throw new Error(p.error || p.detail); setPreview(p) })
      .catch((e) => setErr(e.message))
  }, [tx])

  if (!tx) return null
  const subs = (places.find((p) => String(p.id) === placeId) || {}).sub_places || []
  const body = {
    id: tx.id, source: tx.source, currency: tx.currency,
    friendly_name: name.trim() || null,
    known_place_id: placeId ? Number(placeId) : null,
    sub_place_id: subId ? Number(subId) : null,
  }
  const ready = Boolean(body.friendly_name || body.known_place_id)

  const run = async (fn, okMessage) => {
    setBusy(true)
    setErr(null)
    try {
      const r = await fn()
      if (r.error || r.detail) throw new Error(typeof r.detail === 'string' ? r.detail : r.error || 'Not saved')
      showToast(okMessage(r), 'var(--green)')
      onSaved()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  const saveRule = () => run(
    () => send('/api/finance/aliases', 'POST', { ...body, apply: true }),
    (r) => `Rule saved: ${r.applied} named` + (r.flagged ? `, ${r.flagged} flagged for review` : ''),
  )
  const saveOne = () => run(
    () => send('/api/finance/annotation', 'PUT', { ...body, display_name: body.friendly_name }),
    () => 'Saved for this transaction',
  )
  const clearOne = () => run(
    () => send('/api/finance/annotation/clear', 'POST', { id: tx.id, source: tx.source, currency: tx.currency }),
    () => 'Name and place removed from this transaction',
  )

  return (
    <Modal open onClose={onClose} title="Edit transaction" width="520px">
      <div style={{ marginBottom: 12 }}>
        <div style={{ fontWeight: 600, wordBreak: 'break-word' }}>{tx.merchant || tx.description || '(no description)'}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>
          {dayLabel(tx.timestamp)} · {money(tx.amount, tx.currency)}
        </div>
      </div>

      {/* Only rows from the transaction list carry their note; elsewhere saving could overwrite one not shown. */}
      {'note' in tx && (
        <NoteEditor key={`${tx.source}|${tx.currency}|${tx.id}`} tx={tx} noteId={tx.note_id} text={tx.note}
                    onSaved={onSaved} showToast={showToast} />
      )}

      <label className="field-label">Friendly name</label>
      <input type="text" value={name} maxLength={120} placeholder="e.g. Jekyll and Hyde"
             onChange={(e) => setName(e.target.value)} style={{ width: '100%', marginBottom: 12 }} />

      <label className="field-label">Known place</label>
      <select value={placeId} onChange={(e) => { setPlaceId(e.target.value); setSubId('') }}
              style={{ width: '100%', marginBottom: 12 }}>
        <option value="">(none)</option>
        {places.map((p) => <option key={p.id} value={p.id}>{p.label || `Place ${p.id}`}</option>)}
      </select>

      <label className="field-label">Sub-place</label>
      <select value={subId} onChange={(e) => setSubId(e.target.value)} disabled={!subs.length}
              style={{ width: '100%', marginBottom: 14 }}>
        <option value="">{subs.length ? '(none)' : '(this place has no sub-places)'}</option>
        {subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>

      <div className="dim" style={{ fontSize: 12, marginBottom: 14 }}>
        {preview
          ? <>A rule would apply to: <strong style={{ color: 'var(--text-hi)' }}>{previewLabel(preview)}</strong>.
              {' '}Amounts from {money(preview.amount_low, tx.currency)} to {money(preview.amount_high, tx.currency)} count as the
              same (usually {money(Math.abs(preview.amount_centre), tx.currency)}, a tip counted with its payment);
              much larger or smaller ones are flagged, not named.</>
          : 'Checking how many similar transactions there are…'}
      </div>

      {err && <div style={{ color: 'var(--red)', marginBottom: 10, fontSize: 12 }}>{err}</div>}

      <div className="modal-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" disabled={!ready || busy} onClick={saveRule}>
          Apply to all similar{preview ? ` (${preview.matches})` : ''}
        </button>
        <button className="btn btn-ghost" disabled={!ready || busy} onClick={saveOne}>This one only</button>
        {tx.display_name || tx.known_place_id
          ? <button className="btn btn-danger" disabled={busy} onClick={clearOne}>Remove name</button> : null}
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}
