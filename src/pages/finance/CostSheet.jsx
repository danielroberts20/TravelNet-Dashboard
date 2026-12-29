import { useState } from 'react'
import { apiFetch } from '../../api'
import { Button, Check, Field, Sheet } from '../../ui'

const COUNTRIES = {
  US: ['United States', 'USD'], FJ: ['Fiji', 'FJD'], AU: ['Australia', 'AUD'], NZ: ['New Zealand', 'NZD'],
  TH: ['Thailand', 'THB'], VN: ['Vietnam', 'VND'], MY: ['Malaysia', 'MYR'], SG: ['Singapore', 'SGD'],
  ID: ['Indonesia', 'IDR'], KH: ['Cambodia', 'KHR'], CA: ['Canada', 'CAD'], GB: ['United Kingdom', 'GBP'],
}
const NUMBERS = ['col_index', 'rent_index', 'col_plus_rent', 'groceries_index', 'restaurant_index', 'center_lat', 'center_lon']
const EMPTY = {
  country_code: 'AU', city: '', col_index: '', rent_index: '', col_plus_rent: '', groceries_index: '',
  restaurant_index: '', center_lat: '', center_lon: '', source: 'Numbeo 2026', reference_year: '2026',
  is_estimated: false, notes: '',
}

/** Log the price indices for a country or city. The same country and city again replaces the earlier entry. */
export default function CostSheet({ onClose, onSaved }) {
  const [fields, setFields] = useState(EMPTY)
  const [status, setStatus] = useState(null)
  const [saving, setSaving] = useState(false)
  const input = (k) => ({ value: fields[k], onChange: (e) => setFields((f) => ({ ...f, [k]: e.target.value })) })
  const [country, currency] = COUNTRIES[fields.country_code]
  const index = (k) => ({ ...input(k), type: 'number', step: '0.1', min: '0', max: '200' })

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setStatus(null)
    const body = {
      country_code: fields.country_code, country, city: fields.city, local_currency: currency, source: fields.source,
      reference_year: parseInt(fields.reference_year, 10), is_estimated: fields.is_estimated, notes: fields.notes || null,
    }
    for (const k of NUMBERS) if (fields[k] !== '') body[k] = parseFloat(fields[k])
    try {
      const resp = await apiFetch('/api/upload/cost_of_living', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      const d = await resp.json()
      if (!resp.ok) throw new Error(d.error || 'Not saved')
      const r = d.result
      const text = `${r.status === 'updated' ? 'Updated' : 'Added'}: ${r.city ? `${r.city}, ${r.country}` : r.country}`
      setStatus({ ok: true, text })
      setFields(EMPTY)
      onSaved(text)
    } catch (err) {
      setStatus({ ok: false, text: err.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet title="Cost of living" onClose={onClose}>
      <p className="tn-foot">Indices use Numbeo’s scale, where New York is 100.</p>
      <form onSubmit={submit}>
        <div className="tn-fields">
          <Field label="Country *" as="select" required {...input('country_code')}>
            {Object.entries(COUNTRIES).map(([code, [name, cur]]) => <option key={code} value={code}>{name} ({cur})</option>)}
          </Field>
          <Field label="City" placeholder="Optional" {...input('city')} />
          <Field label="Source *" required {...input('source')} />
          <Field label="Reference year *" type="number" min={2020} max={2100} required {...input('reference_year')} />
        </div>
        <Check label="These figures are estimated" checked={fields.is_estimated}
          onChange={(on) => setFields((f) => ({ ...f, is_estimated: on }))} />
        <div className="tn-fields">
          <Field label={fields.is_estimated ? 'Cost of living' : 'Cost of living *'} required={!fields.is_estimated}
            {...index('col_index')} />
          <Field label="Rent" {...index('rent_index')} />
          <Field label="With rent" {...index('col_plus_rent')} />
          <Field label="Groceries" {...index('groceries_index')} />
          <Field label="Restaurants" {...index('restaurant_index')} />
        </div>
        {fields.city.trim() && (
          <div className="tn-fields">
            <Field label="Centre latitude" type="number" step="0.0001" {...input('center_lat')} />
            <Field label="Centre longitude" type="number" step="0.0001" {...input('center_lon')} />
          </div>
        )}
        <Field label="Notes" as="textarea" rows={2} {...input('notes')} />
        {status && <p className={`tn-note tn-tone-${status.ok ? 'green' : 'red'}`} role="status">{status.text}</p>}
        <div className="tn-actions">
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Sheet>
  )
}
