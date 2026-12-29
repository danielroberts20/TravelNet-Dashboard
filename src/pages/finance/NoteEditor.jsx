import { useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { money } from '../../hubStatus'
import { dayLabel } from '../../time'
import { Button, Field } from '../../ui'
import { send } from './FinanceScreen'

/**
 * The note box: add, reword, delete. `noteId` / `text` describe the existing note, if any; `tx` (id, source, currency)
 * is the transaction being edited, if any. With a transaction and no note, an unmatched note can be picked and paired.
 */
export default function NoteEditor({ tx, noteId, text, onSaved }) {
  const [value, setValue] = useState(text || '')
  const [unmatched, setUnmatched] = useState([])
  const [picked, setPicked] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  useEffect(() => {
    if (!tx || noteId) return undefined
    let live = true
    apiJson('/api/finance/spend-notes?limit=50')
      .then((d) => { if (live) setUnmatched((d.items || []).filter((n) => n.status !== 'matched')) })
      .catch(() => {})
    return () => { live = false }
  }, [tx, noteId])

  const run = async (path, method, body, done) => {
    setBusy(true)
    setErr(null)
    try {
      await send(path, method, body)
      onSaved(done)
    } catch (e) {
      setErr(e.message)
      setBusy(false)
    }
  }

  const save = () => {
    const body = { description: value.trim(), note_id: noteId || picked || null }
    if (tx) Object.assign(body, { id: tx.id, source: tx.source, currency: tx.currency })
    run('/api/finance/spend-note', 'PUT', body, 'Note saved')
  }
  const remove = () => run(`/api/finance/spend-note/${encodeURIComponent(noteId)}`, 'DELETE', null, 'Note deleted')

  return (
    <>
      {!noteId && unmatched.length > 0 && (
        <Field label="Use an unmatched note" as="select" value={picked}
          onChange={(e) => {
            setPicked(e.target.value)
            setValue(unmatched.find((n) => n.id === e.target.value)?.description || '')
          }}>
          <option value="">New note</option>
          {unmatched.map((n) => (
            <option key={n.id} value={n.id}>
              {dayLabel(n.noted_at)} {n.amount != null ? money(n.amount, n.currency) : ''} {n.description.slice(0, 40)}
            </option>
          ))}
        </Field>
      )}
      <Field label="Note" as="textarea" rows={2} value={value} maxLength={1000} placeholder="What did you buy?"
        onChange={(e) => setValue(e.target.value)} />
      {err && <p className="tn-note tn-tone-red" role="alert">{err}</p>}
      <div className="tn-actions">
        <Button kind="tinted" disabled={busy || !value.trim()} onClick={save}>Save note</Button>
        {noteId && !confirming && <Button kind="danger" disabled={busy} onClick={() => setConfirming(true)}>Delete note</Button>}
        {noteId && confirming && (
          <>
            <Button kind="danger" disabled={busy} onClick={remove}>Yes, delete it</Button>
            <Button kind="plain" onClick={() => setConfirming(false)}>Keep it</Button>
          </>
        )}
      </div>
    </>
  )
}
