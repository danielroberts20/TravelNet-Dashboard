import { useEffect, useState } from 'react'
import { money, previewLabel } from '../../hubStatus'
import { dayLabel } from '../../time'
import { Button, Field, Sheet } from '../../ui'
import { send } from './FinanceScreen'
import NoteEditor from './NoteEditor'

/**
 * Give a transaction a friendly name and/or a known place and sub-place. The owner chooses whether it applies to this
 * transaction only or becomes a rule for similar ones (same merchant, similar amount). A preview says how many rows a
 * rule would touch before anything is saved.
 *
 * `tx` needs id, source, currency, amount and a merchant or description; display_name / known_place_id /
 * sub_place_id prefill the form for a transaction that already has a name. `onSaved(message)` runs after any change.
 */
export default function NameSheet({ tx, places, onClose, onSaved }) {
  const [name, setName] = useState(tx.display_name || '')
  const [placeId, setPlaceId] = useState(tx.known_place_id ? String(tx.known_place_id) : '')
  const [subId, setSubId] = useState(tx.sub_place_id ? String(tx.sub_place_id) : '')
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  useEffect(() => {
    let live = true
    send('/api/finance/aliases/preview', 'POST', { id: tx.id, source: tx.source, currency: tx.currency })
      .then((p) => { if (live) setPreview(p) })
      .catch((e) => { if (live) setErr(e.message) })
    return () => { live = false }
  }, [tx])

  const subs = (places.find((p) => String(p.id) === placeId) || {}).sub_places || []
  const key = { id: tx.id, source: tx.source, currency: tx.currency }
  const body = {
    ...key,
    friendly_name: name.trim() || null,
    known_place_id: placeId ? Number(placeId) : null,
    sub_place_id: subId ? Number(subId) : null,
  }
  const ready = Boolean(body.friendly_name || body.known_place_id)

  const run = async (path, method, payload, message) => {
    setBusy(true)
    setErr(null)
    try {
      onSaved(message(await send(path, method, payload)))
    } catch (e) {
      setErr(e.message)
      setBusy(false)
    }
  }

  const saveRule = () => run('/api/finance/aliases', 'POST', { ...body, apply: true },
    (r) => `Rule saved: ${r.applied} named` + (r.flagged ? `, ${r.flagged} flagged for review` : ''))
  const saveOne = () => run('/api/finance/annotation', 'PUT', { ...body, display_name: body.friendly_name },
    () => 'Saved for this transaction')
  const clearOne = () => run('/api/finance/annotation/clear', 'POST', key,
    () => 'Name and place removed from this transaction')

  return (
    <Sheet title="Edit transaction" onClose={onClose}>
      <p className="tn-headline">{tx.merchant || tx.description || 'No description'}</p>
      <p className="tn-foot">{tx.timestamp && `${dayLabel(tx.timestamp)} · `}{money(tx.amount, tx.currency)}</p>

      {/* Only rows from the transaction list carry their note; elsewhere saving could overwrite one not shown. */}
      {'note' in tx && <NoteEditor tx={tx} noteId={tx.note_id} text={tx.note} onSaved={onSaved} />}

      <Field label="Friendly name" value={name} maxLength={120} placeholder="e.g. Harbour Coffee"
        onChange={(e) => setName(e.target.value)} />
      <Field label="Known place" as="select" value={placeId}
        onChange={(e) => { setPlaceId(e.target.value); setSubId('') }}>
        <option value="">None</option>
        {places.map((p) => <option key={p.id} value={p.id}>{p.label || `Place ${p.id}`}</option>)}
      </Field>
      <Field label="Sub-place" as="select" value={subId} disabled={!subs.length} onChange={(e) => setSubId(e.target.value)}>
        <option value="">{subs.length ? 'None' : 'This place has no sub-places'}</option>
        {subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Field>

      <p className="tn-note">
        {preview
          ? <>A rule would apply to: <strong>{previewLabel(preview)}</strong>. Amounts from{' '}
              {money(preview.amount_low, tx.currency)} to {money(preview.amount_high, tx.currency)} count as the same
              (usually {money(Math.abs(preview.amount_centre), tx.currency)}, a tip counted with its payment); much larger
              or smaller ones are flagged, not named.</>
          : err ? null : 'Checking how many similar transactions there are…'}
      </p>
      {err && <p className="tn-note tn-tone-red" role="alert">{err}</p>}

      <div className="tn-actions">
        <Button disabled={!ready || busy} onClick={saveRule}>
          Apply to all similar{preview ? ` (${preview.matches})` : ''}
        </Button>
        <Button kind="tinted" disabled={!ready || busy} onClick={saveOne}>This one only</Button>
        {(tx.display_name || tx.known_place_id) && (
          <Button kind="danger" disabled={busy} onClick={clearOne}>Remove name</Button>
        )}
      </div>
    </Sheet>
  )
}
