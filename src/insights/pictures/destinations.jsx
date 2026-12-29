// Destination profiles (L14): a typical day in each leg, two legs side by side.
import { useState } from 'react'
import { COSTS, MEASURES, defaultPair, legKey, legName, number, pounds, spendRows } from '../../destinationsCard'
import { dayLabel } from '../../time'
import { Field } from '../../ui'

const dates = (leg) => `${dayLabel(leg.start)} ${leg.end ? `to ${dayLabel(leg.end)}` : 'so far'}`

function Row({ name, values }) {
  return (
    <tr>
      <td>{name}</td>
      {values.map(([text, note], i) => <td key={i}>{text}{note && <span className="tn-cell-note">{note}</span>}</td>)}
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

export default function Destinations({ data }) {
  const [picked, setPicked] = useState(null)
  const { legs } = data
  const [first, second] = picked || defaultPair(legs)
  const find = (key) => legs.find((l) => legKey(l.country_code, l.start) === key)
  const shown = [find(first), find(second)].filter(Boolean)
  const named = (c) => find(legKey(c.country_code, c.start))
  if (!shown.length) return null
  const options = legs.map((l) => <option key={legKey(l.country_code, l.start)} value={legKey(l.country_code, l.start)}>{legName(l)}, {dates(l)}</option>)

  return (
    <>
      <div>
        <Field label="Leg" as="select" value={first} onChange={(e) => setPicked([e.target.value, second])}>{options}</Field>
        {legs.length > 1 && (
          <Field label="Compare with" as="select" value={second} onChange={(e) => setPicked([first, e.target.value])}>
            <option value="">Nothing</option>{options}
          </Field>
        )}
      </div>
      <div className="tn-table-wrap">
        <table className="tn-table">
          <thead>
            <tr>
              <th>Typical day</th>
              {shown.map((l, i) => (
                <th key={i}>{legName(l)}<span className="tn-cell-note">{l.used_days} of {l.days} days{l.group ? ` · ${l.group}` : ''}</span></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MEASURES.map((m) => <Row key={m.key} name={m.name} values={shown.map((l) => measureCell(m, l.measures[m.key]))} />)}
            <tr className="tn-group"><th colSpan={shown.length + 1}>Spend a day</th></tr>
            <Row name="All" values={shown.map((l) => [pounds(l.spend.per_day), `${l.spend.days} days with statements in`])} />
            {spendRows(shown).map(([name, values]) => <Row key={name} name={name} values={values.map((v) => [pounds(v)])} />)}
            <tr className="tn-group"><th colSpan={shown.length + 1}>Typical payment (a guide to cost of living)</th></tr>
            {COSTS.map((c) => <Row key={c.key} name={c.name} values={shown.map((l) => costCell(l, c))} />)}
          </tbody>
        </table>
      </div>
      {shown[0].closest?.length > 0 && (
        <p className="tn-note">
          Most like {legName(shown[0])}: {shown[0].closest.filter(named).map((c) => `${legName(named(c))} from ${dayLabel(c.start)}`).join(', then ')}.
        </p>
      )}
    </>
  )
}
