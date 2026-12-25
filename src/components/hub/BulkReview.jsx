import { useEffect, useRef, useState } from 'react'
import { apiJson } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { Badge } from '../Badge'
import { Card } from '../Card'
import { Modal } from '../Modal'
import {
  BULK_ACTIONS, DISMISS_REASONS, SNOOZE_CHOICES, bulkBody, bulkLabel, bulkParams, confidenceBadge, groupSuggestion,
  groupTitle, isTyping, keyIntent, severityLabel, stepFocus, ticked, toggled,
} from '../../reviewCard'
import { withWeekdays } from '../../time'

const post = (path, body) => apiJson(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
})

/**
 * The preview that stands between a bulk action and the ledger: every item with what will happen to it, a tick box per
 * row, and nothing runs until "Apply". `spec` = { ids, action, params, suggestedDismiss }.
 */
export function BulkModal({ spec, onClose, onDone }) {
  const [reason, setReason] = useState((spec.params && spec.params.reason) || '')
  const [until, setUntil] = useState('next_upload')
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState(null)
  const [off, setOff] = useState(() => new Set())
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const { params, note: sentNote } = bulkParams(spec.action, { reason, until, note })

  useEffect(() => {
    let live = true
    setPreview(null)
    post('/api/review-queue/bulk/preview', bulkBody(spec.ids, spec.action, params))
      .then((p) => { if (!live) return; if (p.error || p.detail) throw new Error(p.error || p.detail); setPreview(p); setErr(null) })
      .catch((e) => live && setErr(e.message))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.action, JSON.stringify(spec.ids), JSON.stringify(params)])

  const ids = preview ? ticked(preview.items, off) : []
  const first = preview && preview.items.find((r) => r.ok)

  const apply = async () => {
    setBusy(true)
    try {
      const r = await post('/api/review-queue/bulk/apply', bulkBody(ids, spec.action, params, sentNote))
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      onDone(r)
    } catch (e) {
      setErr(e.message)
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`${bulkLabel(spec.action)}: ${spec.ids.length} item${spec.ids.length === 1 ? '' : 's'}`} width="680px">
      {spec.action === 'dismiss' && (
        <div className="rv-panel" style={{ marginTop: 0 }}>
          <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">
            {spec.suggestedDismiss ? <option value="">Use the suggested reason</option> : <option value="">Choose a reason…</option>}
            {DISMISS_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" maxLength={300} />
        </div>
      )}
      {spec.action === 'snooze' && (
        <div className="rv-panel" style={{ marginTop: 0 }}>
          <select value={until} onChange={(e) => setUntil(e.target.value)} aria-label="Snooze until">
            {SNOOZE_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      )}
      {err && <div style={{ color: 'var(--red)', fontSize: 12, margin: '8px 0' }}>{err}</div>}
      {!preview && !err && <div className="dim" style={{ padding: '12px 0' }}>Checking what would happen…</div>}
      {preview && (
        <>
          <div style={{ margin: '12px 0 4px', fontWeight: 600 }}>
            This would affect {ids.length} of {preview.count} item{preview.count === 1 ? '' : 's'}
            {preview.skipped ? <span className="dim" style={{ fontWeight: 400 }}> ({preview.skipped} cannot run)</span> : null}
          </div>
          {first && <div className="dim" style={{ fontSize: 12, marginBottom: 8 }}>{first.will}</div>}
          <div className="rv-bulk-rows">
            {preview.items.map((r) => (
              <label key={r.id} className={`rv-bulk-row${r.ok ? '' : ' skipped'}`}>
                <input type="checkbox" disabled={!r.ok} checked={r.ok && !off.has(r.id)} onChange={() => setOff(toggled(off, r.id))} />
                <span style={{ flex: 1, minWidth: 0 }}>{withWeekdays(r.headline) || `Item ${r.id}`}</span>
                <span className="dim" style={{ fontSize: 12 }}>{r.ok ? severityLabel(r.severity) || '' : r.skip}</span>
              </label>
            ))}
          </div>
        </>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        <button className="btn btn-primary btn-sm" disabled={busy || ids.length === 0} onClick={apply}>
          {busy ? 'Applying…' : `${bulkLabel(spec.action)}: apply to ${ids.length}`}
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
        <span className="dim" style={{ fontSize: 12, alignSelf: 'center' }}>One Undo reverses the whole batch.</span>
      </div>
    </Modal>
  )
}

/** One card per pattern: how many, how much, why, and the action the server suggests for all of them. */
export function GroupCard({ g, onBulk, onShow, focused = false }) {
  const sug = groupSuggestion(g)
  const [variant, conf] = confidenceBadge(g.suggestion && g.suggestion.confidence)
  const money = severityLabel(g.severity)
  const run = (action) => onBulk({
    ids: g.item_ids, action, params: sug && sug.action === action ? sug.params || {} : {},
    suggestedDismiss: !!sug && sug.action === 'dismiss' && action === 'dismiss',
  })
  return (
    <Card style={{ marginBottom: 10 }} className={focused ? 'rv-focus' : undefined}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: '1 1 320px' }}>
          <div style={{ fontWeight: 600 }}>{groupTitle(g)}</div>
          {g.cause && <div style={{ fontSize: 12, marginTop: 4 }}><b>Likely cause:</b> {g.cause}</div>}
          {g.truncated && <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>Only the first {g.item_ids.length} can be applied at once.</div>}
        </div>
        <div style={{ textAlign: 'right' }}>
          {money && <div style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>{money} at stake</div>}
          {sug && <div style={{ marginTop: 4 }}><Badge variant={variant}>{conf}</Badge></div>}
        </div>
      </div>
      <ul className="rv-group-examples">
        {g.examples.map((e) => <li key={e.id} className="dim">{withWeekdays(e.headline)}</li>)}
        {g.count > g.examples.length && <li className="dim">…and {g.count - g.examples.length} more</li>}
      </ul>
      {sug && g.suggestion.reason && <div className="dim" style={{ fontSize: 12 }}><b>Suggested:</b> {withWeekdays(g.suggestion.reason)}</div>}
      {!sug && <div className="dim" style={{ fontSize: 12 }}>No known pattern fits these, so nothing is suggested.</div>}
      <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {sug && (
          <button className="btn btn-primary btn-sm" onClick={() => run(sug.action)}>
            ✓ {bulkLabel(sug.action)}: review and apply to {g.item_ids.length}
          </button>
        )}
        {BULK_ACTIONS.filter(([id]) => !sug || id !== sug.action).map(([id, label]) => (
          <button key={id} className="btn btn-ghost btn-sm" onClick={() => run(id)}>{label}</button>
        ))}
        <button className="btn btn-ghost btn-sm" onClick={() => onShow(g)}>Show the items</button>
      </div>
    </Card>
  )
}

/** The Groups view: patterns of two or more items; everything else stays in the Items view. */
export function GroupsView({ version, onBulk, onShow, blocked = false, onHelp }) {
  const { data, error, loading, reload } = usePolling('/api/review-queue/groups?domain=finance', 30000)
  useEffect(() => { reload() }, [version, reload])
  const [focusKey, setFocusKey] = useState(null)
  const groupsList = (data && data.groups) || []
  const keyOf = (g) => `${g.key}|${g.suggestion && g.suggestion.action}`
  const latest = useRef({})
  latest.current = { groupsList, focusKey, blocked, onBulk, onShow, onHelp }
  useEffect(() => {
    const onKey = (e) => {
      const s = latest.current
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || s.blocked || isTyping(e.target)) return
      const intent = keyIntent(e.key)
      if (!['next', 'prev', 'apply', 'show', 'help'].includes(intent)) return
      e.preventDefault()
      const keys = s.groupsList.map(keyOf)
      if (intent === 'help') { s.onHelp && s.onHelp(); return }
      if (intent === 'next' || intent === 'prev') {
        const k = stepFocus(keys, s.focusKey, intent === 'next' ? 1 : -1)
        setFocusKey(k)
        return
      }
      const g = s.groupsList.find((x) => keyOf(x) === s.focusKey)
      if (!g) return
      if (intent === 'show') { s.onShow(g); return }
      const sug = groupSuggestion(g)
      if (sug) s.onBulk({ ids: g.item_ids, action: sug.action, params: sug.params || {}, suggestedDismiss: sug.action === 'dismiss' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    const el = document.querySelector('.rv-focus')
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
  }, [focusKey])
  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load the groups: {error}</span></Card>
  if (loading) return <div className="dim">Loading…</div>
  const groups = (data && data.groups) || []
  if (groups.length === 0) {
    return <Card>No patterns to act on in bulk{data && data.singles ? `: the ${data.singles} open items are one-offs, so use the Items view.` : '.'}</Card>
  }
  return (
    <div>
      <div className="dim" style={{ fontSize: 12, marginBottom: 8 }}>
        Items that look alike, biggest money first.{data.singles ? ` ${data.singles} more are one-offs, in the Items view.` : ''}
      </div>
      {groups.map((g) => <GroupCard key={keyOf(g)} g={g} onBulk={onBulk} onShow={onShow} focused={focusKey === keyOf(g)} />)}
    </div>
  )
}
