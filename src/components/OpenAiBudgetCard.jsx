import { useState } from 'react'
import { apiFetch } from '../api'
import { Card } from './Card'
import { describeBudget, describeEntry, parseAmount } from '../openaiBudget'
import { dayLabel } from '../time'

// Estimated remaining OpenAI prepaid credit. TravelNet computes it from the organisation's cost report (OpenAI does not
// expose the balance itself), so it is labelled an estimate and shows when it was last refreshed.
function UpdateBalance({ history, onSaved }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const amount = parseAmount(text)

  const save = async mode => {
    setBusy(true)
    setError(null)
    try {
      const resp = await apiFetch('/api/openai/budget', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode, amount }),
      })
      const body = await resp.json()
      if (!resp.ok) throw new Error(typeof body.detail === 'string' ? body.detail : body.error || `HTTP ${resp.status}`)
      onSaved(body)
      setText('')
      setOpen(false)
    } catch (e) {
      setError(e.message || 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return <button className="btn btn-ghost btn-sm" style={{ marginTop: '10px' }} onClick={() => setOpen(true)}>Update balance</button>
  }
  return (
    <div style={{ marginTop: '10px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
        <input type="text" inputMode="decimal" value={text} onChange={e => setText(e.target.value)}
               placeholder="Amount in US$" aria-label="Amount in US dollars" style={{ width: '140px' }} />
        <button className="btn btn-primary btn-sm" disabled={busy || amount === null} onClick={() => save('set')}>Set balance</button>
        <button className="btn btn-ghost btn-sm" disabled={busy || !amount} onClick={() => save('topup')}>Add top-up</button>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setOpen(false); setError(null) }}>Cancel</button>
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-dim)', marginTop: '6px' }}>
        Set balance takes the figure on OpenAI's billing page. Add top-up adds to the estimate shown here.
      </div>
      {error && <div style={{ fontSize: '12px', color: 'var(--red)', marginTop: '6px' }}>{error}</div>}
      {history?.length > 0 && (
        <ul style={{ fontSize: '11px', color: 'var(--text-dim)', margin: '8px 0 0', paddingLeft: '16px' }}>
          {history.map((e, i) => <li key={i}>{dayLabel(e.set_at.slice(0, 10))}: {describeEntry(e)}</li>)}
        </ul>
      )}
    </div>
  )
}

export default function OpenAiBudgetCard({ budget, onSaved }) {
  const d = describeBudget(budget)
  if (d.tone === 'off') return null
  const barClass = d.tone === 'low' ? 'danger' : ''
  return (
    <>
      <div style={{ marginBottom: '8px' }}><span className="card-title">OpenAI Credit</span></div>
      <Card style={{ marginBottom: '24px' }}>
        {d.tone === 'error' ? (
          <div style={{ fontSize: '12px', color: 'var(--text-dim)' }}>{d.message}</div>
        ) : (
          <>
            <div className="grid grid-3" style={{ marginBottom: '8px' }}>
              <div><div className="stat-label">Estimated remaining</div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: '20px', color: d.tone === 'low' ? 'var(--red)' : 'var(--text-hi)' }}>{d.remaining}</div></div>
              <div><div className="stat-label">Spent since {dayLabel(d.since)}</div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: '20px', color: 'var(--text-hi)' }}>{d.spent}</div></div>
              <div><div className="stat-label">Balance entered</div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: '20px', color: 'var(--text-hi)' }}>{d.starting}</div></div>
            </div>
            <div className="progress-bar-bg" style={{ height: '6px' }}>
              <div className={`progress-bar-fill${barClass ? ' ' + barClass : ''}`} style={{ width: d.fill + '%' }} />
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-dim)', marginTop: '4px' }}>
              {d.fill}% of the entered balance left. An estimate from OpenAI's cost report{d.asOf ? `, as of ${d.asOf}` : ''}.
              {d.note && <span style={{ color: 'var(--yellow)' }}> {d.note}</span>}
            </div>
          </>
        )}
        <UpdateBalance history={budget.history} onSaved={onSaved} />
      </Card>
    </>
  )
}
