import { useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { Badge } from '../Badge'
import { Card } from '../Card'
import { agoLabel } from '../../hubStatus'
import { capLabel, handledLine, hitsLabel, offerLine, ruleBody, severityLabel } from '../../reviewCard'
import { withWeekdays } from '../../time'

const post = (path, body) => apiJson(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
})

/**
 * "Always do this?": shown after the same decision has been made by hand several times. Nothing is created unless
 * Create rule is pressed. `onDone(message?)` is called after a rule is made or the offer is turned down.
 */
export function RuleOfferBar({ offer, onDone, onError }) {
  const [name, setName] = useState(offer.name || '')
  const [merchantOnly, setMerchantOnly] = useState(false)
  const [noCap, setNoCap] = useState(false)
  const [cap, setCap] = useState(String(offer.max_severity ?? 50))
  const [applyNow, setApplyNow] = useState(false)
  const [busy, setBusy] = useState(false)
  const body = ruleBody(offer, { name, merchantOnly, cap, noCap, applyNow })

  const create = async () => {
    setBusy(true)
    try {
      const r = await post('/api/review-queue/rules', body)
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      onDone(`Rule made${r.applied ? `; handled ${r.applied} open item${r.applied === 1 ? '' : 's'} now` : ''}`)
    } catch (e) {
      setBusy(false)
      onError(e.message)
    }
  }

  return (
    <div className="rv-offer" role="region" aria-label="Make a rule">
      <div style={{ fontWeight: 600 }}>{offerLine(offer)}</div>
      <div className="dim" style={{ fontSize: 12, margin: '4px 0 8px' }}>{offer.description}</div>
      <div className="rv-panel" style={{ marginTop: 0 }}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Rule name" aria-label="Rule name" />
        <label className="rv-check"><input type="checkbox" checked={!noCap} onChange={(e) => setNoCap(!e.target.checked)} /> Only up to £
          <input type="number" min="0" style={{ width: 80 }} value={cap} disabled={noCap} onChange={(e) => setCap(e.target.value)} aria-label="Money cap" /> at stake</label>
        {offer.merchant && <label className="rv-check"><input type="checkbox" checked={merchantOnly} onChange={(e) => setMerchantOnly(e.target.checked)} /> Only for “{offer.merchant}”</label>}
        {offer.would_cover > 0 && <label className="rv-check"><input type="checkbox" checked={applyNow} onChange={(e) => setApplyNow(e.target.checked)} /> Also handle the {offer.would_cover} open now</label>}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={create}>Create rule</button>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onDone()}>Not now</button>
        <span className="dim" style={{ fontSize: 12, alignSelf: 'center' }}>A rule never edits anything, and you can switch it off at any time.</span>
      </div>
    </div>
  )
}

/** Every rule in plain words, with its hits and an on/off switch. */
export function RulesList({ version, onChanged, onError }) {
  const { data, error, loading, reload } = usePolling('/api/review-queue/rules', 30000)
  useEffect(() => { reload() }, [version, reload])
  const [busy, setBusy] = useState(null)
  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load the rules: {error}</span></Card>
  if (loading) return <div className="dim">Loading…</div>
  const rules = (data && data.rules) || []
  const change = async (rule, changes) => {
    setBusy(rule.id)
    try {
      const r = await post(`/api/review-queue/rules/${rule.id}`, changes)
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      await reload()
      onChanged()
    } catch (e) {
      onError(e.message)
    } finally {
      setBusy(null)
    }
  }
  if (rules.length === 0) {
    return <Card>No rules yet. After you make the same decision by hand three times, the card offers to make one. Nothing is made unless you say so.</Card>
  }
  return (
    <div>
      {rules.map((r) => (
        <Card key={r.id} style={{ marginBottom: 10, opacity: r.enabled ? 1 : 0.6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: '1 1 320px' }}>
              <div style={{ fontWeight: 600 }}>{r.name}</div>
              <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>{r.description}</div>
              {r.condition.merchant && <div className="dim" style={{ fontSize: 12 }}>Only for “{r.condition.merchant}”.</div>}
            </div>
            <div style={{ textAlign: 'right' }}>
              <Badge variant={r.enabled ? 'green' : 'dim'}>{r.enabled ? 'On' : 'Off'}</Badge>
              <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>{hitsLabel(r)}</div>
              <div className="dim" style={{ fontSize: 12 }}>{capLabel(r.condition.max_severity)}</div>
            </div>
          </div>
          <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost btn-sm" disabled={busy === r.id} onClick={() => change(r, { enabled: !r.enabled })}>
              {r.enabled ? 'Switch off' : 'Switch on'}
            </button>
            {r.condition.max_severity != null
              ? <button className="btn btn-ghost btn-sm" disabled={busy === r.id} onClick={() => change(r, { clear_cap: true })}>Remove the money cap</button>
              : <button className="btn btn-ghost btn-sm" disabled={busy === r.id} onClick={() => change(r, { max_severity: 50 })}>Cap at £50</button>}
          </div>
        </Card>
      ))}
    </div>
  )
}

/** What rules (and the reconcile run) closed without a person. A rule's work can be undone from here. */
export function AutoHandled({ version, onUndo }) {
  const [days, setDays] = useState(7)
  const { data, error, loading, reload } = usePolling(`/api/review-queue/auto-handled?days=${days}`, 30000)
  useEffect(() => { reload() }, [version, reload])
  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load the log: {error}</span></Card>
  if (loading) return <div className="dim">Loading…</div>
  const rows = (data && data.items) || []
  return (
    <div>
      <div className="rv-panel" style={{ marginTop: 0, marginBottom: 8 }}>
        <span className="dim" style={{ fontSize: 12 }}>Closed without you in the last</span>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Days">
          {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d === 1 ? 'day' : `${d} days`}</option>)}
        </select>
      </div>
      {rows.length === 0 && <Card>Nothing was handled automatically in this time.</Card>}
      {rows.map((r) => (
        <Card key={r.action_id} style={{ marginBottom: 8, opacity: r.undone ? 0.55 : 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: '1 1 320px' }}>
              <div style={{ fontSize: 13 }}>{withWeekdays(r.headline)}</div>
              <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>{handledLine(r)} · {agoLabel(r.handled_at)}{r.undone ? ' · undone' : ''}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              {severityLabel(r.severity) && <div style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>{severityLabel(r.severity)}</div>}
              {r.undoable && <button className="btn btn-ghost btn-sm" style={{ marginTop: 4 }} onClick={() => onUndo(r.action_id)}>Undo</button>}
            </div>
          </div>
        </Card>
      ))}
    </div>
  )
}
