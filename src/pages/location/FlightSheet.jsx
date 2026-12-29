import { useState } from 'react'
import { apiFetch } from '../../api'
import { Button, Field, Sheet } from '../../ui'

const EMPTY = {
  origin_iata: '', destination_iata: '',
  departed_date: '', departed_time: '',
  arrived_date: '', arrived_time: '',
  airline: '', flight_number: '', seat_class: '', notes: '',
}

/** Log a flight by hand. `onAdded` runs once it has been saved. */
export function FlightSheet({ onClose, onAdded }) {
  const [fields, setFields] = useState(EMPTY)
  const [status, setStatus] = useState(null)
  const [saving, setSaving] = useState(false)
  const input = (k) => ({ value: fields[k], onChange: (e) => setFields((f) => ({ ...f, [k]: e.target.value })) })

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setStatus(null)
    const { departed_date, departed_time, arrived_date, arrived_time, ...rest } = fields
    const body = { ...rest, departed_at: `${departed_date}T${departed_time}`, arrived_at: `${arrived_date}T${arrived_time}` }
    Object.keys(body).forEach((k) => { if (!body[k]) delete body[k] })
    try {
      const resp = await apiFetch('/api/upload/flight', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      const d = await resp.json()
      if (!resp.ok) throw new Error(d.error || 'Upload failed')
      const r = d.result
      const duration = r.duration_mins != null ? `${Math.floor(r.duration_mins / 60)}h ${r.duration_mins % 60}m` : ''
      const distance = r.distance_km != null ? `${r.distance_km.toLocaleString()} km` : ''
      setStatus({ ok: true, text: `Added ${r.origin?.iata} → ${r.destination?.iata} · ${duration} · ${distance}` })
      setFields(EMPTY)
      onAdded()
    } catch (err) {
      setStatus({ ok: false, text: err.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet title="Add flight" onClose={onClose}>
      <p className="tn-foot">Times are the local time at each airport. The server works out the time zones.</p>
      <form onSubmit={submit}>
        <div className="tn-fields">
          <Field label="Origin IATA *" placeholder="SYD" maxLength={3} required {...input('origin_iata')} />
          <Field label="Destination IATA *" placeholder="LHR" maxLength={3} required {...input('destination_iata')} />
          <Field label="Departed, date *" type="date" required {...input('departed_date')} />
          <Field label="Departed, time *" type="time" required {...input('departed_time')} />
          <Field label="Arrived, date *" type="date" required {...input('arrived_date')} />
          <Field label="Arrived, time *" type="time" required {...input('arrived_time')} />
          <Field label="Airline" placeholder="Qantas" {...input('airline')} />
          <Field label="Flight number" placeholder="QF1" {...input('flight_number')} />
        </div>
        <Field label="Seat class" as="select" {...input('seat_class')}>
          <option value="">—</option>
          <option value="economy">Economy</option>
          <option value="premium_economy">Premium Economy</option>
          <option value="business">Business</option>
        </Field>
        <Field label="Notes" as="textarea" rows={2} placeholder="Optional notes" {...input('notes')} />
        {status && <p className={`tn-note tn-tone-${status.ok ? 'green' : 'red'}`} role="status">{status.text}</p>}
        <div className="tn-actions">
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Log flight'}</Button>
        </div>
      </form>
    </Sheet>
  )
}
