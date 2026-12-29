import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../api'
import CardMap, { VisibleCardMap } from '../../components/hub/CardMap'
import { Time } from '../../components/Time'
import { useTime } from '../../contexts/TimeContext'
import { agoLabel } from '../../hubStatus'
import { actionRows } from '../../reviewInbox'
import { swipeVerdict, isTyping } from '../../reviewCard'
import { withWeekdays } from '../../time'
import { Button, Card, Fold, Pill, Tile } from '../../ui'

export const AREA_LOOK = {
  finance: { icon: 'wallet', tone: 'green' }, location: { icon: 'pin', tone: 'teal' }, health: { icon: 'heart', tone: 'pink' },
}
export const CONFIDENCE_TONE = { high: 'green', medium: 'orange', low: 'gray' }

function Compare({ compare }) {
  return (
    <div className="tn-cmp-wrap">
      <table className="tn-cmp">
        <thead><tr><th /><th>{compare.columns[0]}</th><th>{compare.columns[1]}</th></tr></thead>
        <tbody>
          {compare.rows.map((r) => (
            <tr key={r.label} className={r.differs ? 'tn-differs' : undefined}>
              <td>{r.label}{r.differs ? ' ≠' : ''}</td><td>{withWeekdays(r.a)}</td><td>{withWeekdays(r.b)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {compare.note && <div className="tn-cmp-note">{compare.note}</div>}
    </div>
  )
}

function Table({ table }) {
  if (table.rows.length === 0) return <p className="tn-ask-text">Nothing to show any more.</p>
  const headed = table.columns.some(Boolean)
  return (
    <div className="tn-cmp-wrap">
      <table className="tn-cmp">
        {headed && <thead><tr>{table.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>}
        <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{withWeekdays(v)}</td>)}</tr>)}</tbody>
      </table>
      {table.truncated > 0 && <div className="tn-cmp-note">…and {table.truncated} more.</div>}
    </div>
  )
}

function Facts({ facts }) {
  return (
    <div className="tn-cmp-wrap">
      <table className="tn-cmp">
        <tbody>
          {facts.map((f) => (
            <tr key={f.label}><td>{f.label}</td><td>{f.at ? <Time value={f.at} /> : f.value === null ? 'never' : withWeekdays(f.value)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function History({ id, version, onUndo }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let live = true
    apiJson(`/api/v1/review/items/${id}/history`)
      .then((d) => { if (live) { if (d.error || d.unavailable?.length) setError(d.error || 'TravelNet did not answer'); else setRows(d.rows) } })
      .catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [id, version])
  if (error) return <p className="tn-ask-text">Could not load the history: {error}</p>
  if (!rows) return <p className="tn-ask-text">Loading history…</p>
  if (rows.length === 0) return <p className="tn-ask-text">No decisions yet.</p>
  return rows.map((h) => (
    <div key={h.id} className="tn-ask-text">
      <Time value={h.at} /> · {h.text}
      {h.undo_post && <Button kind="plain" onClick={() => onUndo(h.undo_post)}>Undo</Button>}
    </div>
  ))
}

// A finger can swipe a card: right does the suggestion, left dismisses. Only touches count, and forms, tables, maps and
// buttons keep their own gestures.
function Swipe({ disabled, onSwipe, children }) {
  const start = useRef(null)
  const [dx, setDx] = useState(0)
  const onStart = (e) => {
    const t = e.touches[0]
    const own = e.target.closest('button, a, label, summary, .tn-cmp-wrap, .maplibregl-map')
    start.current = disabled || e.touches.length !== 1 || isTyping(e.target) || own ? null : { x: t.clientX, y: t.clientY }
  }
  const onMove = (e) => {
    if (!start.current) return
    const mx = e.touches[0].clientX - start.current.x
    const my = e.touches[0].clientY - start.current.y
    setDx(swipeVerdict(mx, my, 20) ? Math.max(-140, Math.min(140, mx)) : 0)
  }
  const onEnd = (e) => {
    const s = start.current
    const t = e.changedTouches?.[0]
    start.current = null
    setDx(0)
    const dir = s && t ? swipeVerdict(t.clientX - s.x, t.clientY - s.y) : null
    if (dir) onSwipe(dir)
  }
  const side = dx > 40 ? ' tn-swipe-right' : dx < -40 ? ' tn-swipe-left' : ''
  return (
    <div className={`tn-swipe${side}`} data-hint={dx > 40 ? 'Do the suggestion' : dx < -40 ? 'Dismiss' : ''}
         style={dx ? { transform: `translateX(${dx * 0.45}px)` } : undefined}
         onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={() => { start.current = null; setDx(0) }}>
      {children}
    </div>
  )
}

/**
 * One card, drawn from what the server sent. `onAct(card, action)` posts a direct action or opens its sheet;
 * `picked`/`onPick` are given while cards are being ticked for a bulk action.
 */
export default function ReviewCard({ card, busy, focused, version, picked, onPick, onAct, onSwipe, onUndo, onName }) {
  const [history, setHistory] = useState(false)
  const [showMap, setShowMap] = useState(false)
  const { day } = useTime()
  const look = AREA_LOOK[card.area] || { icon: 'check', tone: 'blue' }
  const { chips, main, later } = actionRows(card)
  const sug = card.suggestion
  const lead = main.find((a) => a.suggested) || later.find((a) => a.suggested)
  const button = (a, kind) => (
    <Button key={a.id} kind={kind} disabled={busy} onClick={() => onAct(card, a)}>{a.suggested ? `✓ ${a.label}` : a.label}</Button>
  )
  const consequences = card.actions.filter((a) => a.consequence)
  const known = card.actions.length > 0

  return (
    <div className={focused ? 'tn-focus' : undefined} data-card={card.id} aria-busy={busy}>
      <Swipe disabled={busy || !known} onSwipe={(dir) => onSwipe(card, dir)}>
        <Card>
          <div className="tn-ask">
            <div className="tn-ask-top">
              {onPick && (
                <label className="tn-ask-pick">
                  <input type="checkbox" checked={picked} onChange={() => onPick(card.id)} aria-label="Select this card" />
                </label>
              )}
              <Tile icon={look.icon} tone={look.tone} />
              <Pill tone={look.tone}>{card.kind_label}</Pill>
              <span className="tn-foot">{card.created_at ? agoLabel(card.created_at) : ''}</span>
            </div>
            <div className={`tn-ask-why tn-tone-${card.stake ? 'orange' : 'gray'}`}>{card.priority}</div>
            <h2 className="tn-ask-title">{withWeekdays(card.headline)}</h2>
            {card.reason && <p className="tn-ask-text">{withWeekdays(card.reason)}</p>}
            {card.cause && <p className="tn-ask-text"><b>Likely cause:</b> {withWeekdays(card.cause)}</p>}
            {card.snoozed && <p className="tn-ask-text">Snoozed until {card.snoozed.startsWith('a new') ? card.snoozed : day(card.snoozed)}.</p>}
            {card.compare && <Compare compare={card.compare} />}
            {card.table && <Table table={card.table} />}
            {card.facts.length > 0 && <Facts facts={card.facts} />}
            {card.more.length > 0 && (
              <Fold label="More and nearby rows">
                {card.more.map((m) => <p key={m.label} className="tn-ask-text"><b>{m.label}:</b> {withWeekdays(m.text)}</p>)}
              </Fold>
            )}
            {card.map && card.map.open && <VisibleCardMap id={card.id} map={card.map} />}
            {card.map && !card.map.open && (
              <>
                <Button kind="plain" onClick={() => setShowMap(!showMap)}>{showMap ? 'Hide map' : 'Show map'}</Button>
                {showMap && <CardMap id={card.id} map={card.map} />}
              </>
            )}
            {card.links.length > 0 && (
              <div className="tn-actions">
                {card.links.map((l) => <Link key={l.link} className="tn-link" to={l.link}>{l.text} →</Link>)}
              </div>
            )}
            {card.draft && (
              <p className="tn-ask-text"><b>Suggested explanation:</b> {withWeekdays(card.draft.text)}<br />{card.draft.note}</p>
            )}

            {sug?.reason && (
              <p className="tn-ask-text">
                <b>Suggested:</b> {withWeekdays(sug.reason)} {sug.action && <Pill tone={CONFIDENCE_TONE[sug.confidence]}>{sug.confidence_label}</Pill>}
              </p>
            )}
            {chips.length > 0 && (
              <div className="tn-actions" role="group" aria-label="Answers">
                {chips.map((a) => (
                  <button key={a.id} type="button" disabled={busy} onClick={() => onAct(card, a)}
                          className={`tn-btn tn-btn-${a.suggested ? 'filled' : 'tinted'}${a.highlight && !a.suggested ? ' tn-btn-marked' : ''}`}>
                    {a.suggested ? `✓ ${a.label}` : a.label}
                  </button>
                ))}
              </div>
            )}
            {lead && !lead.chip && (
              <>
                <button type="button" className="tn-btn tn-btn-filled tn-wide" disabled={busy} onClick={() => onAct(card, lead)}>✓ {lead.label}</button>
                {lead.consequence && <p className="tn-cmp-note">{lead.consequence}</p>}
              </>
            )}
            <div className="tn-actions">
              {card.rename && <Button kind="tinted" onClick={() => onName(card.rename)}>Name it…</Button>}
              {main.filter((a) => a !== lead).map((a) => button(a, 'tinted'))}
              {later.filter((a) => a !== lead).map((a) => button(a, 'plain'))}
            </div>
            {consequences.length > 0 && (
              <Fold label="What each choice does">
                {card.actions.filter((a) => a.consequence).map((a) => <p key={a.id} className="tn-ask-text"><b>{a.label}:</b> {a.consequence}</p>)}
              </Fold>
            )}
            <button type="button" className="tn-link" aria-expanded={history} onClick={() => setHistory(!history)}>
              {history ? 'Hide history' : 'History'}
            </button>
            {history && <History id={card.id} version={version} onUndo={onUndo} />}
          </div>
        </Card>
      </Swipe>
    </div>
  )
}
