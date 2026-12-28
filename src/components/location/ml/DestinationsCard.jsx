import { useEffect, useState } from 'react'
import { apiJson } from '../../../api'
import { COSTS, MEASURES, defaultPair, legKey, legName, number, pounds, spendRows } from '../../../destinationsCard'
import { MODE_BADGE } from '../../../mlModels'
import { dayLabel } from '../../../time'
import { Card } from '../../Card'

const dim = { color: 'var(--text-dim)', fontSize: 12 }
const heading = { ...dim, fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em', textAlign: 'left', paddingTop: 14 }
const cell = { textAlign: 'right', padding: '3px 0 3px 12px' }

const dates = (leg) => `${dayLabel(leg.start)} ${leg.end ? `to ${dayLabel(leg.end)}` : 'so far'}`

function Picker({ label, value, legs, onChange, none }) {
  return (
    <label style={{ ...dim, display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 220px', minWidth: 0 }}>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} style={{ width: '100%' }}>
        {none && <option value="">Nothing</option>}
        {legs.map((l) => <option key={legKey(l.country_code, l.start)} value={legKey(l.country_code, l.start)}>{legName(l)}, {dates(l)}</option>)}
      </select>
    </label>
  )
}

function Row({ name, values }) {
  return (
    <tr>
      <td>{name}</td>
      {values.map(([text, note], i) => (
        <td key={i} style={cell}>{text}{note && <div style={dim}>{note}</div>}</td>
      ))}
    </tr>
  )
}

const measureCell = (m, v) => [number(v.value, m.digits, m.unit), v.value == null ? `${v.n} days, too few`
  : `${v.low == null || v.low === v.high ? '' : `${number(v.low, m.digits)} to ${number(v.high, m.digits)} · `}${v.n} days`]

const costCell = (leg, c) => {
  const v = leg.costs[c.key]
  const against = v.vs_first == null ? '' : `${number(v.vs_first, 2)}× ${legName({ country_code: leg.first_country })} · `
  return [pounds(v.median), `${against}${v.n} payments`]
}

/** The destination model: a profile of each leg, and two legs side by side. */
export default function DestinationsCard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState(null)

  useEffect(() => {
    apiJson('/api/location/ml/destinations')
      .then((d) => { if (d.error) throw new Error(d.error); setData(d) })
      .catch((e) => setError(e.message))
  }, [])

  const status = data?.status
  const legs = data?.legs || []
  const [first, second] = picked || defaultPair(legs)
  const find = (key) => legs.find((l) => legKey(l.country_code, l.start) === key)
  const shown = [find(first), find(second)].filter(Boolean)
  const named = (c) => find(legKey(c.country_code, c.start))

  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>Destination profiles</div>
        {status && <span className={`badge ${MODE_BADGE[status.mode] || 'badge-dim'}`}>{status.mode}</span>}
      </div>
      {error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Could not load: {error}</div>}
      {!error && !data && <div style={{ ...dim, marginTop: 10 }}>Loading…</div>}
      {status?.last_error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Last run failed: {status.last_error}</div>}
      {data && <div style={{ ...dim, marginTop: 8 }}>{status?.reason || 'This model has not run yet.'}</div>}
      {shown.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
            <Picker label="Leg" value={first} legs={legs} onChange={(v) => setPicked([v, second])} />
            {legs.length > 1 && <Picker label="Compare with" value={second} legs={legs} none onChange={(v) => setPicked([first, v])} />}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: 13, marginTop: 10, borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Typical day</th>
                  {shown.map((l, i) => (
                    <th key={i} style={cell}>{legName(l)}<div style={dim}>{l.used_days} of {l.days} days{l.group ? ` · ${l.group}` : ''}</div></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MEASURES.map((m) => <Row key={m.key} name={m.name} values={shown.map((l) => measureCell(m, l.measures[m.key]))} />)}
                <tr><th style={heading} colSpan={shown.length + 1}>Spend a day</th></tr>
                <Row name="All" values={shown.map((l) => [pounds(l.spend.per_day), `${l.spend.days} days with statements in`])} />
                {spendRows(shown).map(([name, values]) => <Row key={name} name={name} values={values.map((v) => [pounds(v)])} />)}
                <tr><th style={heading} colSpan={shown.length + 1}>Typical payment (a guide to cost of living)</th></tr>
                {COSTS.map((c) => <Row key={c.key} name={c.name} values={shown.map((l) => costCell(l, c))} />)}
              </tbody>
            </table>
          </div>
          {shown[0].closest?.length > 0 && (
            <div style={{ ...dim, marginTop: 12 }}>
              Most like {legName(shown[0])}: {shown[0].closest.filter(named).map((c) => `${legName(named(c))} from ${dayLabel(c.start)}`).join(', then ')}.
            </div>
          )}
        </>
      )}
    </Card>
  )
}
