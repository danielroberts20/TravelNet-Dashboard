import { useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { bulkBody, bulkLabel, severityLabel, ticked, toggled } from '../../reviewCard'
import { startValues } from '../../reviewInbox'
import { withWeekdays } from '../../time'
import { Button, Sheet } from '../../ui'
import { Fields } from './ActionSheet'

export const post = (path, body) => apiJson(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
})

/**
 * The preview between a bulk action and the ledger: every card with what will happen to it, a tick box each, and nothing
 * runs until Apply. `spec` = { ids, action, params }; `actions` are the server's bulk actions with their fields.
 */
export default function BulkSheet({ spec, actions, onClose, onDone }) {
  const fields = actions.find((a) => a.id === spec.action)?.fields || []
  const [values, setValues] = useState(() => ({ ...startValues(fields), ...(spec.params || {}) }))
  const [preview, setPreview] = useState(null)
  const [off, setOff] = useState(() => new Set())
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const note = (values.note || '').trim()
  const params = Object.fromEntries(Object.entries(values).filter(([k, v]) => k !== 'note' && v !== ''))

  useEffect(() => {
    let live = true
    setPreview(null)
    post('/api/review-queue/bulk/preview', bulkBody(spec.ids, spec.action, params))
      .then((p) => { if (!live) return; if (p.error || p.detail) throw new Error(p.error || p.detail); setPreview(p); setError(null) })
      .catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [spec.action, JSON.stringify(spec.ids), JSON.stringify(params)]) // eslint-disable-line react-hooks/exhaustive-deps

  const ids = preview ? ticked(preview.items, off) : []
  const apply = async () => {
    setBusy(true)
    try {
      const r = await post('/api/review-queue/bulk/apply', bulkBody(ids, spec.action, params, note))
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      onDone(spec.action, r)
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  const first = preview?.items.find((r) => r.ok)

  return (
    <Sheet title={`${bulkLabel(spec.action)}: ${spec.ids.length} cards`} onClose={onClose}>
      <Fields fields={fields} values={values} set={(k, v) => setValues((old) => ({ ...old, [k]: v }))} />
      {error && <p className="tn-ask-text tn-tone-red">{error}</p>}
      {!preview && !error && <p className="tn-ask-text">Working out what this would do…</p>}
      {preview && (
        <>
          {first && <p className="tn-ask-text">{first.will}</p>}
          <div className="tn-bulk-list">
            {preview.items.map((r) => (
              <label key={r.id} className="tn-check">
                <input type="checkbox" disabled={!r.ok} checked={r.ok && !off.has(r.id)} onChange={() => setOff(toggled(off, r.id))} />
                <span>{withWeekdays(r.headline) || `Card ${r.id}`}<br />
                  <span className="tn-foot">{r.ok ? severityLabel(r.severity) || '' : r.skip}</span></span>
              </label>
            ))}
          </div>
        </>
      )}
      <div className="tn-actions">
        <button type="button" className="tn-btn tn-btn-filled tn-wide" disabled={busy || ids.length === 0} onClick={apply}>
          {busy ? 'Applying…' : `${bulkLabel(spec.action)}: apply to ${ids.length}`}
        </button>
      </div>
      <p className="tn-cmp-note">One Undo reverses the whole batch.</p>
    </Sheet>
  )
}
