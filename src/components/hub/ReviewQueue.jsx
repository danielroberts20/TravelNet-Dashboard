import { useEffect, useRef, useState } from 'react'
import { apiJson } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { Badge } from '../Badge'
import { Card } from '../Card'
import { useToast } from '../Toast'
import { agoLabel, money } from '../../hubStatus'
import { BULK_ACTIONS, actionBody, batchUndoText, bulkOutcome, doneLabel, groupTitle, toggled } from '../../reviewCard'
import { BulkModal, GroupsView } from './BulkReview'
import { AutoHandled, RuleOfferBar, RulesList } from './RulesView'
import TxnMismatchCard from './TxnMismatchCard'

const post = (path, body) => apiJson(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
})

/** How each kind of item reads. Unknown kinds fall back to the title and the payload's simple fields. */
function Summary({ item }) {
  const p = item.payload || {}
  if (item.kind === 'unique_amount') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{p.merchant || item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {String(p.timestamp || '').slice(0, 10)} · {money(p.amount, p.currency)} · usually about {money(p.usual_amount, p.currency)}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
          Far from the usual amount for this merchant, so no name or place was applied. Is it a different kind of purchase?
        </div>
      </>
    )
  }
  if (item.kind === 'unnamed_place') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          visited {p.visits}× · {p.minutes} min in total · last {String(p.last_visited || '').slice(0, 10) || 'never'}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>The map has a circle here but no name yet.</div>
      </>
    )
  }
  if (item.kind === 'suspicious_jump') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {String(p.timestamp || '').slice(0, 16).replace('T', ' ')} UTC · about {p.distance_km} km{p.speed_kmh ? `, roughly ${p.speed_kmh} km/h` : ''}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
          Faster than a plane with no flight on record, so probably a bad GPS fix the noise checks missed.
        </div>
      </>
    )
  }
  if (item.kind === 'hr_spike') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {String(p.timestamp || '').slice(0, 16).replace('T', ' ')} UTC · {p.min_bpm} to {p.max_bpm} bpm, average {p.avg_bpm}{p.source ? ` · ${p.source}` : ''}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>Outside what a heart does, so probably a bad sensor reading.</div>
      </>
    )
  }
  if (item.kind === 'sleep_overlap') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {p.overlaps} overlapping record{p.overlaps === 1 ? '' : 's'}{(p.sources || []).length ? ` · ${p.sources.join(', ')}` : ''}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
          Two sleep records cover the same time, so that night's sleep may be counted twice.
        </div>
      </>
    )
  }
  const simple = Object.entries(p).filter(([, v]) => ['string', 'number'].includes(typeof v)).slice(0, 5)
  return (
    <>
      <div style={{ fontWeight: 600 }}>{item.title}</div>
      {simple.length > 0 && (
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {simple.map(([k, v]) => `${k}: ${v}`).join(' · ')}
        </div>
      )}
    </>
  )
}

const fmt = (v) => (v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v))

/** Everything the finder recorded for an item. A finance mismatch shows its two sources side by side. */
function Details({ item }) {
  const p = item.payload || {}
  const th = { textAlign: 'left', padding: '2px 12px 2px 0', fontWeight: 600 }
  const td = { padding: '2px 12px 2px 0' }
  const table = { fontFamily: 'var(--mono)', fontSize: 12, borderCollapse: 'collapse' }
  if (p.api !== undefined || p.manual !== undefined) {
    const a = p.api, m = p.manual
    const keys = [...new Set([...Object.keys(a || {}), ...Object.keys(m || {})])]
    return (
      <div style={{ marginTop: 10, overflowX: 'auto' }}>
        <div className="dim" style={{ fontSize: 12, marginBottom: 4 }}>Found by the check: {fmt(p.type).replaceAll('_', ' ')}. Differences are marked.</div>
        <table style={table}>
          <thead><tr><th style={th} /><th style={th}>Bank API</th><th style={th}>Manual / import</th></tr></thead>
          <tbody>
            {keys.map((k) => {
              const differs = fmt(a && a[k]) !== fmt(m && m[k])
              return (
                <tr key={k} style={differs ? { color: 'var(--yellow)' } : undefined}>
                  <td style={td} className="dim">{k}{differs ? ' ≠' : ''}</td><td style={td}>{a ? fmt(a[k]) : 'no matching row'}</td><td style={td}>{m ? fmt(m[k]) : 'no matching row'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    )
  }
  const entries = Object.entries(p)
  return (
    <div style={{ marginTop: 10, overflowX: 'auto' }}>
      <table style={table}>
        <tbody>
          <tr><td style={td} className="dim">reference</td><td style={td}>{item.ref_key}</td></tr>
          {entries.map(([k, v]) => <tr key={k}><td style={td} className="dim">{k}</td><td style={td}>{fmt(v)}</td></tr>)}
          {entries.length === 0 && <tr><td style={td} className="dim" colSpan={2}>The finder recorded nothing more.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

/**
 * The shared review queue for one domain. `actions(item)` may return extra buttons for a kind, such as "Name it…".
 * Resolve means "I dealt with it"; dismiss means "not a problem" and the finder will not raise it again.
 */
export default function ReviewQueue({ domain, actions, onChange }) {
  // Finance has three views: the items (ordered by money at stake), the groups of look-alike items, and the snoozed ones.
  const [view, setView] = useState('items')
  const finance = domain === 'finance'
  const snoozedView = finance && view === 'snoozed'
  const query = `domain=${domain}&status=open&limit=100${finance ? '&order=severity' : ''}${snoozedView ? '&snoozed=only' : ''}`
  const { data, error, loading, reload } = usePolling(`/api/review-queue?${query}`, 30000)
  const [busy, setBusy] = useState(null)
  const [undo, setUndo] = useState(null)        // { kind: 'item'|'batch', id, label } for 10 seconds after an action
  const undoTimer = useRef(null)
  useEffect(() => () => clearTimeout(undoTimer.current), [])
  const [open, setOpen] = useState(() => new Set())
  const toggle = (id) => setOpen((o) => toggled(o, id))
  const [selected, setSelected] = useState(() => new Set())
  const [selecting, setSelecting] = useState(false)   // tick boxes shown
  const [bulkAction, setBulkAction] = useState('dismiss')
  const [spec, setSpec] = useState(null)          // the open bulk preview, or null
  const [groupFilter, setGroupFilter] = useState(null)   // { title, ids } while one group's items are shown
  const [version, setVersion] = useState(0)       // bumps after changes so the Groups, Rules and Auto-handled views reload
  const [offer, setOffer] = useState(null)        // an "Always do this?" offer from the server, or null
  const { showToast, Toast } = useToast()
  const items = data?.items || []
  const shown = groupFilter ? items.filter((i) => groupFilter.ids.includes(i.id)) : items

  const changed = async () => {
    setVersion((v) => v + 1)
    await reload()
    onChange && onChange()
  }

  const offerUndo = (kind, id, label) => {
    clearTimeout(undoTimer.current)
    setUndo({ kind, id, label })
    undoTimer.current = setTimeout(() => setUndo(null), 10000)
  }

  const act = async (item, action) => {
    setBusy(item.id)
    try {
      const r = await post(`/api/review-queue/${item.id}/${action}`, { resolution: action === 'dismiss' ? 'not a problem' : 'done' })
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      await changed()
    } catch (e) {
      showToast(`Not saved: ${e.message}`, 'var(--red)')
    } finally {
      setBusy(null)
    }
  }

  const run = async (item, action, params, note) => {
    setBusy(item.id)
    try {
      const r = await post(`/api/review-queue/${item.id}/action`, actionBody(action, params, note))
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      offerUndo('item', r.action_id, doneLabel(action))
      setOffer(r.rule_offer || null)
      await changed()
    } catch (e) {
      showToast(`Not saved: ${e.message}`, 'var(--red)')
    } finally {
      setBusy(null)
    }
  }

  const undoItem = async (actionId) => {
    try {
      const r = await post(`/api/review-queue/actions/${actionId}/undo`)
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      showToast('Undone', 'var(--green)')
      await changed()
    } catch (e) {
      showToast(`Could not undo: ${e.message}`, 'var(--red)')
    }
  }

  const undoBatch = async (batchId) => {
    try {
      const r = await post(`/api/review-queue/bulk/${batchId}/undo`)
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      showToast(batchUndoText(r), (r.failed || []).length ? 'var(--yellow)' : 'var(--green)')
      await changed()
    } catch (e) {
      showToast(`Could not undo: ${e.message}`, 'var(--red)')
    }
  }

  const undoNow = (u) => {
    clearTimeout(undoTimer.current)
    setUndo(null)
    return u.kind === 'batch' ? undoBatch(u.id) : undoItem(u.id)
  }

  const bulkDone = async (res) => {
    const action = spec.action
    setSpec(null)
    setSelected(new Set())
    setSelecting(false)
    const [text, err] = bulkOutcome(action, res)
    if ((res.done || []).length) offerUndo('batch', res.batch_id, text)
    setOffer(res.rule_offer || null)
    if (err) showToast(err, 'var(--red)')
    await changed()
  }

  const switcher = finance && (
    <div className="rv-views" role="tablist">
      {[['items', 'Items'], ['groups', 'Groups'], ['snoozed', 'Snoozed'], ['rules', 'Rules'], ['auto', 'Auto-handled']].map(([id, label]) => (
        <button key={id} role="tab" aria-selected={view === id} className={`btn btn-sm ${view === id ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => { setView(id); setSelected(new Set()); setSelecting(false); if (id !== 'items') setGroupFilter(null) }}>{label}</button>
      ))}
    </div>
  )
  const undoBar = undo && (
    <div className="rv-undo" role="status">
      <span>{undo.label}.</span>
      <button className="btn btn-primary btn-sm" onClick={() => undoNow(undo)}>Undo</button>
    </div>
  )
  const modal = spec && <BulkModal spec={spec} onClose={() => setSpec(null)} onDone={bulkDone} />
  const offerBar = finance && offer && (
    <RuleOfferBar key={`${offer.group_key}|${offer.action}`} offer={offer}
                  onDone={(msg) => { setOffer(null); if (msg) showToast(msg, 'var(--green)'); changed() }}
                  onError={(m) => showToast(`Not saved: ${m}`, 'var(--red)')} />
  )

  if (finance && (view === 'rules' || view === 'auto')) {
    return (
      <div>
        {switcher}
        {offerBar}
        {view === 'rules'
          ? <RulesList version={version} onChanged={() => { setVersion((v) => v + 1) }} onError={(m) => showToast(`Not saved: ${m}`, 'var(--red)')} />
          : <AutoHandled version={version} onUndo={undoItem} />}
        {undoBar}<Toast />
      </div>
    )
  }

  if (finance && view === 'groups') {
    return (
      <div>
        {switcher}
        {offerBar}
        <GroupsView version={version} onBulk={setSpec} onShow={(g) => { setGroupFilter({ title: groupTitle(g), ids: g.item_ids }); setView('items') }} />
        {modal}{undoBar}<Toast />
      </div>
    )
  }

  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load the review queue: {error}</span></Card>
  if (loading) return <div className="dim">Loading…</div>
  if (shown.length === 0) return <div>{switcher}<Card>{snoozedView ? 'Nothing is snoozed.' : 'Nothing to review. 🎉'}</Card>{undoBar}<Toast /></div>

  const selectable = finance && !snoozedView
  const mismatchIds = shown.filter((i) => i.kind === 'txn_mismatch' && i.explanation).map((i) => i.id)
  const picking = selectable && (selecting || selected.size > 0 || !!groupFilter)
  const selectBar = picking && (
    <div className="rv-selbar">
      {groupFilter && <span className="dim">Showing: {groupFilter.title} <button className="btn btn-ghost btn-sm" onClick={() => setGroupFilter(null)}>Show all</button></span>}
      <span>{selected.size} selected</span>
      <select value={bulkAction} onChange={(e) => setBulkAction(e.target.value)} aria-label="Action for the selected items">
        {BULK_ACTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <button className="btn btn-primary btn-sm" disabled={selected.size === 0}
              onClick={() => setSpec({ ids: [...selected].slice(0, 100), action: bulkAction, params: {}, suggestedDismiss: false })}>Review and apply</button>
      <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set(mismatchIds.slice(0, 100)))}>Select all</button>
      <button className="btn btn-ghost btn-sm" onClick={() => { setSelected(new Set()); setSelecting(false) }}>Done selecting</button>
    </div>
  )

  return (
    <div>
      {switcher}
      {offerBar}
      {selectBar}
      {selectable && !picking && mismatchIds.length > 1 && (
        <div style={{ marginBottom: 8, textAlign: 'right' }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelecting(true)}>Select several…</button>
        </div>
      )}
      {shown.map((item) => item.kind === 'txn_mismatch' && item.explanation ? (
        <Card key={item.id} style={{ marginBottom: 10, opacity: busy === item.id ? 0.6 : 1 }}>
          <div className="rv-card-row">
            {picking && (
              <input type="checkbox" className="rv-pick" checked={selected.has(item.id)} onChange={() => setSelected(toggled(selected, item.id))}
                     aria-label="Select this item" />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <TxnMismatchCard item={item} busy={busy === item.id} onAct={(a, p, n) => run(item, a, p, n)} onUndo={undoItem} />
            </div>
          </div>
        </Card>
      ) : (
        <Card key={item.id} style={{ marginBottom: 10, opacity: busy === item.id ? 0.6 : 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: '1 1 320px' }}><Summary item={item} /></div>
            <div style={{ textAlign: 'right' }}>
              <Badge variant="yellow">{item.kind.replaceAll('_', ' ')}</Badge>
              <div className="dim" style={{ fontSize: 11, marginTop: 4 }}>{agoLabel(item.created_at)}</div>
            </div>
          </div>
          {open.has(item.id) && <Details item={item} />}
          <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {actions && actions(item)}
            <button className="btn btn-ghost btn-sm" onClick={() => toggle(item.id)}>{open.has(item.id) ? 'Hide details' : 'Details'}</button>
            <button className="btn btn-ghost btn-sm" disabled={busy === item.id} onClick={() => act(item, 'dismiss')}>
              Not a problem
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy === item.id} onClick={() => act(item, 'resolve')}>
              ✓ Done
            </button>
          </div>
        </Card>
      ))}
      {modal}
      {undoBar}
      <Toast />
    </div>
  )
}
