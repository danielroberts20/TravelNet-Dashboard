import { useState } from 'react'
import { apiFetch } from '../../api'
import { Time } from '../../components/Time'
import { parseAmount } from '../../openaiBudget'
import { dayLabel } from '../../time'
import { Bar, Button, Card, Field } from '../../ui'

function UpdateBalance({ history, onSaved }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const amount = parseAmount(text)

  const save = async (mode) => {
    setBusy(true)
    setError(null)
    try {
      const resp = await apiFetch('/api/openai/budget', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode, amount }),
      })
      const body = await resp.json()
      if (!resp.ok) throw new Error(typeof body.detail === 'string' ? body.detail : body.error || `HTTP ${resp.status}`)
      await onSaved()
      setText('')
      setOpen(false)
    } catch (e) {
      setError(e.message || 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  if (!open) return <div className="tn-actions"><Button kind="tinted" onClick={() => setOpen(true)}>Update balance</Button></div>
  return (
    <>
      <Field label="Amount in US$" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="tn-actions">
        <Button disabled={busy || amount === null} onClick={() => save('set')}>Set balance</Button>
        <Button kind="tinted" disabled={busy || !amount} onClick={() => save('topup')}>Add top-up</Button>
        <Button kind="plain" disabled={busy} onClick={() => { setOpen(false); setError(null) }}>Cancel</Button>
      </div>
      <p className="tn-foot">Set balance takes the figure on OpenAI’s billing page. Add top-up adds to the estimate shown here.</p>
      {error && <p className="tn-note tn-tone-red" role="alert">{error}</p>}
      {history.map((e, i) => <p key={i} className="tn-foot">{e.at && `${dayLabel(e.at.slice(0, 10))}: `}{e.text}</p>)}
    </>
  )
}

/** Estimated remaining OpenAI prepaid credit: an estimate TravelNet works out, so it says how old it is. */
export default function CreditCard({ credit, onSaved }) {
  return (
    <Card title="OpenAI credit">
      {credit.message ? <p className="tn-foot">{credit.message}</p> : (
        <>
          <Bar label="Estimated remaining" value={credit.remaining} share={credit.share} tone={credit.status === 'ok' ? 'blue' : 'red'} />
          <dl className="tn-facts">
            <div><dt>Spent{credit.since && ` since ${dayLabel(credit.since)}`}</dt><dd>{credit.spent}</dd></div>
            <div><dt>Balance entered</dt><dd>{credit.starting}</dd></div>
          </dl>
          <p className="tn-foot">{credit.text}{credit.as_of && <> As of <Time value={credit.as_of} />.</>}</p>
          {credit.note && <p className="tn-note tn-tone-orange">{credit.note}</p>}
        </>
      )}
      <UpdateBalance history={credit.history} onSaved={onSaved} />
    </Card>
  )
}
