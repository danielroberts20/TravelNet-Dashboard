import { useEffect, useRef, useState } from 'react'
import { apiJson } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { Badge } from '../Badge'
import { Card } from '../Card'
import { useToast } from '../Toast'
import { agoLabel, money } from '../../hubStatus'
import {
  BULK_ACTIONS, actionBody, batchUndoText, bulkOutcome, dismissReasons, doneLabel, explained, groupTitle, isTyping, itemPlan, keyIntent, modeChoice, refocus,
  snoozeChoices, stepFocus, toggled,
} from '../../reviewCard'
import { KeysHelp, KeysHint, Swipeable } from './ReviewKeys'
import { BulkModal, GroupsView } from './BulkReview'
import { AutoHandled, RuleOfferBar, RulesList } from './RulesView'
import RecentActions from './RecentActions'
import TxnMismatchCard from './TxnMismatchCard'
import { dayLabel, withWeekdays } from '../../time'
import { Time } from '../Time'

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
          {dayLabel(p.timestamp)} · {money(p.amount, p.currency)} · usually about {money(p.usual_amount, p.currency)}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
          Far from the usual amount for this merchant, so no name or place was applied. Is it a different kind of purchase?
        </div>
      </>
    )
  }
  if (item.kind === 'ml_phase_change') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>A stretch or type of day to confirm or name.</div>
      </>
    )
  }
  if (item.kind === 'low_sleep') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>Say whether the watch recorded the whole night.</div>
      </>
    )
  }
  if (item.kind === 'ml_surprise_day') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>Say what was different, or that nothing was.</div>
      </>
    )
  }
  if (item.kind === 'unnamed_place') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{withWeekdays(item.title)}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          visited {p.visits}× · {p.minutes} min in total · last {p.last_visited ? <Time value={p.last_visited} /> : 'never'}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>The map has a circle here but no name yet.</div>
      </>
    )
  }
  if (item.kind === 'suspicious_jump') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{withWeekdays(item.title)}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          <Time value={p.timestamp} /> · about {p.distance_km} km{p.speed_kmh ? `, roughly ${p.speed_kmh} km/h` : ''}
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
        <div style={{ fontWeight: 600 }}>{withWeekdays(item.title)}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          <Time value={p.timestamp} /> · {p.min_bpm} to {p.max_bpm} bpm, average {p.avg_bpm}{p.source ? ` · ${p.source}` : ''}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>Outside what a heart does, so probably a bad sensor reading.</div>
      </>
    )
  }
  if (item.kind === 'sleep_overlap') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{withWeekdays(item.title)}</div>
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
      <div style={{ fontWeight: 600 }}>{withWeekdays(item.title)}</div>
      {simple.length > 0 && (
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {simple.map(([k, v]) => `${k}: ${v}`).join(' · ')}
        </div>
      )}
    </>
  )
}

const fmt = (v) => (v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : withWeekdays(String(v)))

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
      <div className="rv-table-scroll" style={{ marginTop: 10 }}>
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
    <div className="rv-table-scroll" style={{ marginTop: 10 }}>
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
  const [updating, setUpdating] = useState(false)   // places changed and their cards are being worked out again
  const { data, error, loading, reload } = usePolling(`/api/review-queue?${query}`, updating ? 4000 : 30000)
  useEffect(() => setUpdating(!!data?.updating), [data])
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
  const [focusId, setFocusId] = useState(null)    // the card the keys act on
  const [mode, setMode] = useState(null)          // { type: 'dismiss' | 'snooze', id } while a number picks the reason or time
  const [cmd, setCmd] = useState(null)            // { id, type, n }: asks one card to open its own form
  const [help, setHelp] = useState(false)
  const cmdN = useRef(0)
  const lastIndex = useRef(0)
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
      const expected = item.domain === 'location' ? item.explanation?.hash : null
      const r = await post(`/api/review-queue/${item.id}/action`, actionBody(action, params, note, expected))
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      offerUndo('item', r.action_id, doneLabel(action))
      setOffer(r.rule_offer || null)
      await changed()
    } catch (e) {
      showToast(`Not saved: ${e.message}`, 'var(--red)')
      await reload()      // show the card as it is now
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

  const send = (id, type) => { cmdN.current += 1; setCmd({ id, type, n: cmdN.current }) }

  // What a key or a swipe does to one item: run the suggestion, or open the item's own form (a person still picks a
  // reason or confirms an edit). Edit never runs from a key press alone.
  const carry = (item, intent, touch = false) => {
    const plan = itemPlan(item, intent)
    if (plan.kind === 'run') { run(item, plan.action, plan.params); return }
    if (plan.kind === 'none') { if (plan.message) showToast(plan.message, 'var(--yellow)'); return }
    send(item.id, plan.panel)
    setMode(!touch && (plan.panel === 'dismiss' || plan.panel === 'snooze') ? { type: plan.panel, id: item.id } : null)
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

  const keyed = finance || domain === 'health' || domain === 'location'           // the hubs whose items carry an explanation and its actions
  const itemsView = keyed && (!finance || view === 'items')
  const mismatches = shown.filter(explained)
  const latest = useRef({})
  latest.current = { keyed, finance, help, itemsView, mismatches, focusId, mode, spec, undo, selected, run, carry, send, undoNow, showToast }
  useEffect(() => {
    const onKey = (e) => {
      const s = latest.current
      if (!s.keyed || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      if (s.help) { if (e.key === '?' || e.key === 'Escape') { e.preventDefault(); setHelp(false) } return }
      if (!s.itemsView || s.spec || document.querySelector('.rv-edit, .rv-confirm')) return
      const intent = keyIntent(e.key, s.mode && s.mode.type)
      if (!intent) return
      const ids = s.mismatches.map((i) => i.id)
      const item = s.mismatches.find((i) => i.id === s.focusId)
      if (intent === 'help') { e.preventDefault(); setHelp((h) => !h); return }
      if (intent === 'cancel') {
        if (s.mode) { setMode(null); if (item) s.send(item.id, 'close') }
        return
      }
      e.preventDefault()
      if (intent === 'next' || intent === 'prev') {
        setMode(null)
        if (item) s.send(item.id, 'close')
        setFocusId(stepFocus(ids, s.focusId, intent === 'next' ? 1 : -1))
        return
      }
      if (intent === 'undo') { if (s.undo) s.undoNow(s.undo); else s.showToast('Nothing to undo just now. Use the History on a card for older actions.', 'var(--yellow)'); return }
      if (!item) { s.showToast('Press j to pick an item first.', 'var(--yellow)'); return }
      if (intent.startsWith('reason:') || intent.startsWith('until:')) {
        const pick = modeChoice(intent, dismissReasons(item.explanation), snoozeChoices(item.explanation))
        setMode(null)
        if (pick) s.run(item, pick.action, pick.params)
        return
      }
      if (intent === 'tick') { if (!s.finance) return; setSelecting(true); setSelected(toggled(s.selected, item.id)); return }
      if (['apply', 'dismiss', 'snooze', 'edit'].includes(intent)) s.carry(item, intent)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Focus follows the list: after an action the item that took its place is focused, and the focused card scrolls into view.
  useEffect(() => {
    const ids = mismatches.map((i) => i.id)
    const idx = ids.indexOf(focusId)
    if (idx !== -1) lastIndex.current = idx
    else if (focusId != null) {
      setFocusId(refocus(ids, focusId, lastIndex.current))
      setMode(null)
    }
  }, [data, groupFilter]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = document.querySelector('.rv-focus')
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
  }, [focusId])

  const switcher = finance && (
    <div className="rv-views" role="tablist">
      {[['items', 'Items'], ['groups', 'Groups'], ['snoozed', 'Snoozed'], ['rules', 'Rules'], ['auto', 'Auto-handled']].map(([id, label]) => (
        <button key={id} role="tab" aria-selected={view === id} className={`btn btn-sm ${view === id ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => { setView(id); setSelected(new Set()); setSelecting(false); setMode(null); if (id !== 'items') setGroupFilter(null) }}>{label}</button>
      ))}
      <button className="btn btn-ghost btn-sm rv-refresh" onClick={() => changed()} aria-label="Refresh">↻</button>
    </div>
  )
  const keysHint = keyed && (!finance || view === 'items' || view === 'groups') && <KeysHint mode={mode && mode.type} onHelp={() => setHelp(true)} />
  const helpModal = <KeysHelp open={help} onClose={() => setHelp(false)} />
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

  const recent = <RecentActions domain={domain} version={version} onUndone={changed} />

  if (finance && (view === 'rules' || view === 'auto')) {
    return (
      <div className="rv-list">
        {switcher}
        {offerBar}
        {view === 'rules'
          ? <RulesList version={version} onChanged={() => { setVersion((v) => v + 1) }} onError={(m) => showToast(`Not saved: ${m}`, 'var(--red)')} />
          : <AutoHandled version={version} onUndo={undoItem} />}
        {recent}{undoBar}<Toast />
      </div>
    )
  }

  if (finance && view === 'groups') {
    return (
      <div className="rv-list">
        {switcher}
        {keysHint}
        {offerBar}
        <GroupsView version={version} onBulk={setSpec} blocked={!!spec || help} onHelp={() => setHelp(true)}
                    onShow={(g) => { setGroupFilter({ title: groupTitle(g), ids: g.item_ids }); setView('items') }} />
        {recent}{modal}{helpModal}{undoBar}<Toast />
      </div>
    )
  }

  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load the review queue: {error}</span></Card>
  if (loading) return <div className="dim">Loading…</div>
  const updatingNote = updating && (
    <div className="rv-updating" role="status"><span className="rv-spinner" aria-hidden="true" />Updating cards…</div>
  )
  if (shown.length === 0) return <div className="rv-list">{switcher}{updatingNote}<Card>{snoozedView ? 'Nothing is snoozed.' : 'Nothing to review. 🎉'}</Card>{recent}{undoBar}<Toast /></div>

  const selectable = finance && !snoozedView
  const mismatchIds = mismatches.map((i) => i.id)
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
    <div className="rv-list">
      {switcher}
      {updatingNote}
      {keysHint}
      {offerBar}
      {selectBar}
      {selectable && !picking && mismatchIds.length > 1 && (
        <div style={{ marginBottom: 8, textAlign: 'right' }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelecting(true)}>Select several…</button>
        </div>
      )}
      {shown.map((item) => explained(item) ? (
        <Swipeable key={item.id} disabled={!!spec || busy === item.id} rightHint="Do the suggestion" leftHint="Dismiss"
                   onSwipe={(dir) => { setFocusId(item.id); carry(item, dir === 'right' ? 'apply' : 'swipe-left', true) }}>
        <Card style={{ marginBottom: 10, opacity: busy === item.id ? 0.6 : 1 }} className={focusId === item.id ? 'rv-focus' : undefined}>
          <div className="rv-card-row">
            {picking && (
              <input type="checkbox" className="rv-pick" checked={selected.has(item.id)} onChange={() => setSelected(toggled(selected, item.id))}
                     aria-label="Select this item" />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <TxnMismatchCard item={item} busy={busy === item.id} onAct={(a, p, n) => run(item, a, p, n)} onUndo={undoItem}
                               cmd={cmd && cmd.id === item.id ? cmd : null} keyMode={mode && mode.id === item.id ? mode.type : null} />
            </div>
          </div>
        </Card>
        </Swipeable>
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
      {recent}
      {modal}
      {helpModal}
      {undoBar}
      <Toast />
    </div>
  )
}
