import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../api'
import { Badge } from '../Badge'
import { Modal } from '../Modal'
import { agoLabel } from '../../hubStatus'
import CardMap, { VisibleCardMap } from './CardMap'
import {
  confidenceBadge, diffLine, dismissReasons, editParams, needsInput, orderedActions, splitActions,
  severityLabel, snoozeChoices, undoableAction, suggestedNote,
} from '../../reviewCard'
import { dayLabel, withWeekdays } from '../../time'
import { Time } from '../Time'

const fmt = (v) => (v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : withWeekdays(String(v)))

/** The two sources side by side, the differing fields marked, then the computed gap. */
function Evidence({ ex }) {
  const table = ex.evidence && ex.evidence.table
  if (table) {            // kinds that are not a bank-versus-statement pair show a plain table
    return (
      <div className="rv-evidence rv-evidence-table">
        {table.rows.length === 0 ? <div className="dim">Nothing to show any more.</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{table.columns.map((c, i) => <th key={i} style={{ textAlign: 'left', padding: '2px 8px 2px 0' }}>{c}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={/\S{16}/.test(String(v)) ? 'rv-long' : undefined} style={{ padding: '2px 8px 2px 0' }}>{withWeekdays(v)}</td>)}</tr>)}</tbody>
          </table>
        )}
        {ex.evidence.truncated > 0 && <div className="dim" style={{ fontSize: 12, marginTop: 6 }}>…and {ex.evidence.truncated} more.</div>}
      </div>
    )
  }
  const rows = ex.evidence.rows.filter((r) => r.api != null || r.manual != null)
  return (
    <div className="rv-evidence">
      <div className="rv-evidence-head"><span /><span>Bank API</span><span>Statement</span></div>
      {rows.map((r) => (
        <div key={r.field} className={`rv-evidence-row${r.differs ? ' differs' : ''}`}>
          <span className="rv-field dim">{r.field}{r.differs ? ' ≠' : ''}</span>
          <span data-side="Bank API">{r.api == null ? 'no matching row' : fmt(r.api)}</span>
          <span data-side="Statement">{r.manual == null ? 'no matching row' : fmt(r.manual)}</span>
        </div>
      ))}
      {diffLine(ex.evidence.diff) && <div className="dim" style={{ fontSize: 12, marginTop: 6 }}>{diffLine(ex.evidence.diff)}</div>}
    </div>
  )
}

function MoreAndContext({ ex }) {
  const more = ex.evidence.more || {}
  const ctx = ex.context || {}
  const groups = [['Same day', ctx.same_day], ['Same amount this week', ctx.same_amount], ['Same merchant', ctx.same_merchant],
    ['Other leg of the conversion', ctx.conversion_legs]].filter(([, rows]) => rows && rows.length)
  const kv = (o) => Object.entries(o || {}).map(([k, v]) => `${k.replaceAll('_', ' ')}: ${fmt(v)}`).join(' · ')
  return (
    <div style={{ marginTop: 10, fontSize: 12 }}>
      {(kv(more.api) || kv(more.manual)) && (
        <div style={{ marginBottom: 6 }}>
          {kv(more.api) && <div className="dim"><b>API</b> · {kv(more.api)}</div>}
          {kv(more.manual) && <div className="dim"><b>Statement</b> · {kv(more.manual)}</div>}
        </div>
      )}
      {groups.length === 0 && <div className="dim">No nearby rows to compare.</div>}
      {groups.map(([label, rows]) => (
        <div key={label} style={{ marginBottom: 4 }}>
          <span className="dim">{label}: </span>
          {rows.map((r) => `${dayLabel(r.date)} ${r.text} ${r.amount} ${r.currency} (${r.side})`).join(' · ')}
        </div>
      ))}
    </div>
  )
}

function History({ itemId, onUndo }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    let live = true
    apiJson(`/api/review-queue/${itemId}`).then((d) => live && setRows(d.history || [])).catch((e) => live && setErr(e.message))
    return () => { live = false }
  }, [itemId])
  if (err) return <div style={{ color: 'var(--red)', fontSize: 12 }}>Could not load the history: {err}</div>
  if (rows == null) return <div className="dim" style={{ fontSize: 12 }}>Loading history…</div>
  const last = undoableAction(rows)
  return (
    <div style={{ marginTop: 8, fontSize: 12 }}>
      {rows.length === 0 && <div className="dim">No decisions yet.</div>}
      {rows.map((h) => (
        <div key={h.id} className="dim" style={{ fontFamily: 'var(--mono)' }}>
          <Time value={h.created_at} /> · {h.actor} · {h.action.replaceAll('_', ' ')}
          {h.note ? ` · ${h.note}` : ''}{h.undone_at ? ' · undone' : ''}
          {last && last.id === h.id && <button className="btn btn-ghost btn-sm" style={{ marginLeft: 8 }} onClick={() => onUndo(h.id)}>Undo</button>}
        </div>
      ))}
    </div>
  )
}

/**
 * The card for a finance mismatch (kind txn_mismatch). Everything it shows comes from the explanation the server stored
 * with the item; `onAct(action, params, note)` runs an action and `onUndo(actionId)` reverses one.
 */
let categoryList = null          // the valid (category -> sub-categories) pairs, fetched once for every card
function loadCategories() {
  if (!categoryList) categoryList = apiJson('/api/category-review/categories').then((d) => d.categories || {}).catch(() => { categoryList = null; return {} })
  return categoryList
}

const IATA = { required: true, maxLength: 3, pattern: '[A-Za-z]{3}', autoCapitalize: 'characters' }
const FLIGHT_FIELDS = [
  ['origin_iata', 'From (airport code)', IATA],
  ['destination_iata', 'To (airport code)', IATA],
  ['departed_at', 'Left (local time there)', { type: 'datetime-local', required: true }],
  ['arrived_at', 'Landed (local time there)', { type: 'datetime-local', required: true }],
  ['airline', 'Airline (optional)', { maxLength: 80 }],
  ['flight_number', 'Flight number (optional)', { maxLength: 80 }],
]

export default function TxnMismatchCard({ item, busy, onAct, onUndo, cmd = null, keyMode = null }) {
  const ex = item.explanation
  const [fold, setFold] = useState(false)
  const [hist, setHist] = useState(false)
  const [panel, setPanel] = useState(null)       // 'dismiss' | 'snooze' | null
  const [reason, setReason] = useState('known_quirk')
  const [note, setNote] = useState('')
  const [why, setWhy] = useState('')             // the note on "Yes, unusual", starting from the suggestion when there is one
  const [until, setUntil] = useState('next_upload')
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(null)   // an action that changes stored data and asks first
  const [showMap, setShowMap] = useState(false)
  const [ticked, setTicked] = useState([])       // the choices of an action that asks for several
  const [spot, setSpot] = useState({ name: '', type: '', radius_m: '' })
  const [cats, setCats] = useState({})
  const [pick, setPick] = useState({ category: '', sub_category: '' })
  const manual = (item.payload && item.payload.manual) || {}
  const [form, setForm] = useState(null)
  const [trip, setTrip] = useState({})             // the flight details form
  const [typed, setTyped] = useState('')           // a figure read off another app

  const acts = orderedActions(ex)
  const { chips, rest } = splitActions(ex)
  const multi = chips.find((a) => a.id === panel && a.options)
  const sug = ex.suggestion || {}
  const flying = acts.find((a) => a.id === panel && a.needs && a.needs.includes('flight'))
  const typing = acts.find((a) => a.id === panel && a.needs && a.needs.includes('value'))
  const [variant, conf] = confidenceBadge(sug.confidence)
  const money = severityLabel(item.severity)

  const openCategory = () => {
    const s = ex.suggestion || {}
    const p = s.action === 'set_category' && s.params ? s.params : { category: '', sub_category: '' }
    setPick({ category: p.category || '', sub_category: p.sub_category || '' })
    setPanel('set_category')
    loadCategories().then(setCats)
  }

  const start = (a) => {
    if (a.id === 'set_category') {
      openCategory()
    } else if (a.confirm) {
      setConfirm(a)
    } else if (a.id === 'confirm_unusual') {
      setWhy(suggestedNote(a))
      setPanel('confirm_unusual')          // a note on why is optional, so it asks before saving
    } else if (a.id === 'edit') {
      const d = a.defaults || {}
      setForm({ amount: d.amount ?? manual.amount ?? '', timestamp: d.timestamp || manual.timestamp || '', description: manual.description || '' })
      setEditing(true)
    } else if (needsInput(a, a.suggested ? sug : null)) {
      setPanel(a.id)
      if (a.needs.includes('flight')) setTrip({ ...a.defaults })
      if (a.needs.includes('value')) setTyped('')
      if (a.needs.includes('name')) setSpot((s) => ({ ...s, radius_m: (a.defaults && a.defaults.radius_m) || '' }))
      if (a.id === 'snooze') setUntil((a.defaults && a.defaults.until) || 'next_upload')
    } else {
      onAct(a.id, a.suggested ? sug.params : {})
    }
  }

  // The queue's keys and swipes ask this card to open its own form, so a person still picks the reason or confirms an edit.
  useEffect(() => {
    if (!cmd) return
    if (cmd.type === 'close') { setPanel(null); setEditing(false); setConfirm(null); return }
    const a = acts.find((x) => x.id === cmd.type)
    if (!a) return
    if (cmd.type === 'set_category') openCategory()
    else if (cmd.type === 'edit' || a.confirm || (a.needs && (a.needs.includes('name') || a.needs.includes('flight')))) start(a)
    else if (cmd.type === 'dismiss') { setPanel('dismiss'); if (sug.action === 'dismiss' && sug.params && sug.params.reason) setReason(sug.params.reason) }
    else if (cmd.type === 'snooze') { setPanel('snooze'); setUntil((a.defaults && a.defaults.until) || 'next_upload') }
    // On a phone the form is far below the card's top: bring it into view.
    setTimeout(() => {
      const f = rootRef.current && rootRef.current.querySelector('.rv-panel, .rv-edit')
      if (f && f.scrollIntoView) f.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }, 60)
  }, [cmd && cmd.n]) // eslint-disable-line react-hooks/exhaustive-deps

  const rootRef = useRef(null)
  const reasons = dismissReasons(ex)
  const untils = snoozeChoices(ex)
  const snoozeKeys = { '1d': '1', '7d': '7', next_upload: 'u' }

  return (
    <div ref={rootRef}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: '1 1 320px' }}>
          <div style={{ fontWeight: 600 }}>{withWeekdays(ex.headline)}</div>
          <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>{withWeekdays(ex.reason)}</div>
          {ex.cause && <div style={{ fontSize: 12, marginTop: 4 }}><b>Likely cause:</b> {withWeekdays(ex.cause.text)}</div>}
        </div>
        <div style={{ textAlign: 'right' }}>
          <Badge variant="yellow">{String(ex.type).replaceAll('_', ' ')}</Badge>
          {money && <div style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>{money} at stake</div>}
          <div className="dim" style={{ fontSize: 11, marginTop: 4 }}>
            {agoLabel(item.created_at)}{item.snoozed_until ? ` · snoozed until ${item.snoozed_until.replace('upload>', 'a new upload after ')}` : ''}
          </div>
        </div>
      </div>

      <Evidence ex={ex} />
      {ex.draft && (
        <div style={{ marginTop: 8, fontSize: 13 }}>
          <b>Suggested explanation:</b> {withWeekdays(ex.draft.text)}
          <div className="dim" style={{ fontSize: 12, marginTop: 2 }}>
            {ex.draft.basis ? `Based on ${ex.draft.basis}. ` : ''}A guess until you save it under “Yes, unusual”, where you can change it.
          </div>
        </div>
      )}
      {!(ex.evidence && ex.evidence.table) && (
        <button className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => setFold(!fold)}>
          {fold ? 'Hide more and nearby rows' : 'More and nearby rows'}
        </button>
      )}
      {fold && <MoreAndContext ex={ex} />}

      {ex.map && !ex.map.open && (
        <button className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => setShowMap(!showMap)}>
          {showMap ? 'Hide map' : 'Show map'}
        </button>
      )}
      {ex.map && !ex.map.open && showMap && <CardMap id={item.id} map={ex.map} />}
      {ex.map && ex.map.open && <VisibleCardMap id={item.id} map={ex.map} />}

      {ex.links && ex.links.length > 0 && (
        <div className="rv-links" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {ex.links.map((l) => <Link key={l.to} className="btn btn-ghost btn-sm" to={l.to}>{l.label}</Link>)}
        </div>
      )}

      {chips.length > 0 && (
        <div className="rv-chips">
          {sug.reason && chips.some((a) => a.suggested) && (
            <div className="dim rv-consequence" style={{ flexBasis: '100%' }}><b>Suggested:</b> {sug.reason}</div>
          )}
          {chips.map((a) => (
            <button key={a.id} className={`btn btn-sm ${a.suggested ? 'btn-primary' : 'btn-ghost'}${a.highlight ? ' rv-chip-hint' : ''}`}
                    disabled={busy} onClick={() => start(a)}>
              {a.suggested ? `✓ ${a.label}` : a.label}
            </button>
          ))}
        </div>
      )}

      {multi && (
        <div className="rv-panel" role="group" aria-label={multi.label}>
          <div className="dim" style={{ flexBasis: '100%', fontSize: 12 }}>Tick each way you travelled, two or more.</div>
          {multi.options.map(([v, l]) => (
            <label key={v} className="rv-tick">
              <input type="checkbox" checked={ticked.includes(v)}
                     onChange={() => setTicked(ticked.includes(v) ? ticked.filter((x) => x !== v) : [...ticked, v])} />
              {l}
            </label>
          ))}
          <div style={{ flexBasis: '100%', display: 'flex', gap: 8 }}>
            <button className="btn btn-primary btn-sm" disabled={busy || ticked.length < 2}
                    onClick={() => { setPanel(null); onAct(multi.id, { modes: ticked }) }}>Save</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>Cancel</button>
          </div>
        </div>
      )}
      <div className="rv-actions">
        {rest.map((a) => (
          <div key={a.id} className={`rv-action${a.suggested ? ' suggested' : ''}`}>
            <div className="rv-action-btn">
              <button className={`btn btn-sm ${a.suggested ? 'btn-primary' : 'btn-ghost'}`} disabled={busy} onClick={() => start(a)}>
                {a.suggested ? `✓ ${a.label}` : a.label}
              </button>
              {a.suggested && <Badge variant={variant}>{conf}</Badge>}
            </div>
            <div className="dim rv-consequence">
              {a.suggested && sug.reason ? <><b>Suggested:</b> {withWeekdays(sug.reason)} </> : null}{a.consequence}
            </div>
          </div>
        ))}
      </div>

      {panel === 'dismiss' && (
        <div className="rv-panel">
          <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">
            {reasons.map(([v, l], i) => <option key={v} value={v}>{keyMode === 'dismiss' ? `${i + 1} · ${l}` : l}</option>)}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" maxLength={300} />
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => { setPanel(null); onAct('dismiss', { reason }, note) }}>Dismiss</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>Cancel</button>
        </div>
      )}
      {panel === 'confirm_unusual' && (
        <form className="rv-panel" onSubmit={(e) => { e.preventDefault(); setPanel(null); onAct('confirm_unusual', {}, why) }}>
          <textarea autoFocus rows={3} value={why} onChange={(e) => setWhy(e.target.value)} onFocus={(e) => e.target.select()}
                    placeholder="Why was it unusual? (optional)" maxLength={300} aria-label="Note" />
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Save</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>Cancel</button>
        </form>
      )}
      {flying && (
        <form className="rv-panel rv-flight" aria-label={flying.label}
              onSubmit={(e) => { e.preventDefault(); setPanel(null); onAct(flying.id, trip) }}>
          {FLIGHT_FIELDS.map(([key, label, props]) => (
            <label key={key}>{label}
              <input value={trip[key] || ''} onChange={(e) => setTrip({ ...trip, [key]: e.target.value })} {...props} />
            </label>
          ))}
          <div className="rv-flight-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Save</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>Cancel</button>
          </div>
        </form>
      )}
      {typing && (
        <form className="rv-panel" onSubmit={(e) => { e.preventDefault(); if (!typed.trim()) return; setPanel(null); onAct(typing.id, { value: typed.trim() }) }}>
          <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={20} aria-label={typing.label}
                 placeholder={(typing.defaults && typing.defaults.placeholder) || 'Value'} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !typed.trim()}>Save</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>Cancel</button>
        </form>
      )}
      {['rename', 'rename_first', 'rename_second'].includes(panel) && (
        <form className="rv-panel" onSubmit={(e) => { e.preventDefault(); if (!spot.name.trim()) return; setPanel(null); onAct(panel, { name: spot.name.trim() }) }}>
          <input autoFocus value={spot.name} onChange={(e) => setSpot({ ...spot, name: e.target.value })} placeholder="Name" maxLength={80} aria-label="Name" />
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !spot.name.trim()}>{panel === 'rename' ? 'Name it' : 'Rename'}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>Cancel</button>
        </form>
      )}
      {panel === 'name_spot' && (
        <form className="rv-panel" onSubmit={(e) => { e.preventDefault(); if (!spot.name.trim()) return; setPanel(null); onAct('name_spot', spot) }}>
          <input autoFocus value={spot.name} onChange={(e) => setSpot({ ...spot, name: e.target.value })} placeholder="Name" maxLength={80} aria-label="Name" />
          <input value={spot.type} onChange={(e) => setSpot({ ...spot, type: e.target.value })} placeholder="Type (optional)" maxLength={40} aria-label="Type" />
          <label className="dim" style={{ fontSize: 12 }}>Radius (m){' '}
            <input type="number" min={10} max={200} value={spot.radius_m} onChange={(e) => setSpot({ ...spot, radius_m: e.target.value })} style={{ width: 70 }} />
          </label>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !spot.name.trim()}>Name it</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>Cancel</button>
        </form>
      )}
      {panel === 'set_category' && (
        <div className="rv-panel">
          <select value={pick.category} onChange={(e) => setPick({ category: e.target.value, sub_category: '' })} aria-label="Category">
            <option value="">Category…</option>
            {Object.keys(cats).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={pick.sub_category} onChange={(e) => setPick({ ...pick, sub_category: e.target.value })} aria-label="Sub-category" disabled={!pick.category}>
            <option value="">Sub-category…</option>
            {(cats[pick.category] || []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" disabled={busy || !pick.category || !pick.sub_category}
                  onClick={() => { setPanel(null); onAct('set_category', pick) }}>Set category</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>Cancel</button>
        </div>
      )}
      {panel === 'snooze' && (
        <div className="rv-panel">
          <select value={until} onChange={(e) => setUntil(e.target.value)} aria-label="Snooze until">
            {untils.map(([v, l]) => <option key={v} value={v}>{keyMode === 'snooze' ? `${snoozeKeys[v]} · ${l}` : l}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => { setPanel(null); onAct('snooze', { until }) }}>Snooze</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>Cancel</button>
        </div>
      )}

      <div style={{ marginTop: 8 }}>
        <button className="btn btn-ghost btn-sm" onClick={() => setHist(!hist)}>{hist ? 'Hide history' : 'History'}</button>
      </div>
      {hist && <History itemId={item.id} onUndo={onUndo} />}

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm ? confirm.label : ''} width="460px">
        {confirm && (
          <div className="rv-confirm">
            <p style={{ marginTop: 0 }}>{confirm.consequence}</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => { const id = confirm.id; setConfirm(null); onAct(id, {}) }}>{confirm.label}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>Cancel</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit the ledger row" width="460px">
        {form && (
          <div className="rv-edit">
            <p className="dim" style={{ fontSize: 12, marginTop: 0 }}>
              Changes the statement row in your ledger. A database snapshot is taken first, the old values are kept and Undo restores them.
              The GBP amount is recomputed.
            </p>
            <label>Amount ({manual.currency})<input type="number" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
            <label>Date and time (UTC)<input value={form.timestamp} onChange={(e) => setForm({ ...form, timestamp: e.target.value })} /></label>
            <label>Description<input value={form.description} maxLength={200} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button className="btn btn-primary btn-sm" disabled={busy || Object.keys(editParams(form, manual)).length === 0}
                      onClick={() => { setEditing(false); onAct('edit', editParams(form, manual)) }}>Save to the ledger</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

