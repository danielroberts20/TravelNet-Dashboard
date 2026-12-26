import { useEffect, useState } from 'react'
import { apiJson } from '../../api'

const failure = (r) => (r.error || r.detail ? (typeof r.detail === 'string' ? r.detail : r.error || 'Not saved') : null)

/**
 * The note box: add, reword, delete. `noteId` / `text` describe the existing note, if any; `tx` (id, source, currency)
 * is the transaction being edited, if any. With a transaction and no note, an unmatched note can be picked and paired.
 */
export default function NoteEditor({ tx, noteId, text, onSaved, showToast }) {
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

  const run = async (path, options, done) => {
    setBusy(true)
    setErr(null)
    try {
      const problem = failure(await apiJson(path, options))
      if (problem) throw new Error(problem)
      showToast(done, 'var(--green)')
      onSaved()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  const save = () => {
    const body = { description: value.trim(), note_id: noteId || picked || null }
    if (tx) Object.assign(body, { id: tx.id, source: tx.source, currency: tx.currency })
    run('/api/finance/spend-note',
        { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 'Note saved')
  }
  const remove = () => run(`/api/finance/spend-note/${encodeURIComponent(noteId)}`, { method: 'DELETE' }, 'Note deleted')

  return (
    <div style={{ marginBottom: 14 }}>
      <label className="field-label">Note</label>
      {!noteId && unmatched.length > 0 && (
        <select value={picked} aria-label="Use an unmatched note" style={{ width: '100%', marginBottom: 8 }}
                onChange={(e) => {
                  setPicked(e.target.value)
                  setValue(unmatched.find((n) => n.id === e.target.value)?.description || '')
                }}>
          <option value="">New note</option>
          {unmatched.map((n) => (
            <option key={n.id} value={n.id}>
              Unmatched: {n.noted_at.slice(0, 10)} {n.amount != null ? `${n.amount} ${n.currency}` : ''} {n.description.slice(0, 40)}
            </option>
          ))}
        </select>
      )}
      <textarea className="note-box" value={value} maxLength={1000} rows={3} placeholder="What did you buy?" aria-label="Note"
                onChange={(e) => setValue(e.target.value)} style={{ width: '100%', resize: 'vertical' }} />
      {err && <div style={{ color: 'var(--red)', margin: '6px 0', fontSize: 12 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        <button className="btn btn-primary btn-sm" disabled={busy || !value.trim()} onClick={save}>Save note</button>
        {noteId && !confirming && (
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => setConfirming(true)}>Delete note</button>
        )}
        {noteId && confirming && (
          <>
            <button className="btn btn-danger btn-sm" disabled={busy} onClick={remove}>Yes, delete it</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>Keep it</button>
          </>
        )}
      </div>
    </div>
  )
}
