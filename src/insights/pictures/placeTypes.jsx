// Place types (L10, with the grouping from L09): what each place is, and where the time at stops went.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { dayLabel } from '../../time'
import { Button, Fold, Switch } from '../../ui'
import { Dot, Legend, Stacked } from '../common'

const FAMILIES = {
  sleep: ['Sleep', '#6b7fd7'], food: ['Food and drink', '#e0913c'], shopping: ['Shopping', '#c76bb0'],
  transport: ['Transport', '#8a94a6'], outdoors: ['Outdoors and exercise', '#4caf72'], culture: ['Culture', '#d9c04a'],
  work: ['Work', '#d9605a'], social: ['Seeing people', '#43b3c4'], other: ['Something else', '#9c7a5b'],
  unknown: ['Unknown', 'var(--tn-separator)'],
}
const label = (key) => FAMILIES[key]?.[0] || key
const colour = (key) => FAMILIES[key]?.[1] || 'var(--tn-separator)'

function Budget({ title, hours, sleep }) {
  const shown = Object.keys(FAMILIES).filter((k) => hours[k] && (sleep || k !== 'sleep'))
  const total = shown.reduce((sum, k) => sum + hours[k], 0)
  return (
    <div>
      <div className="tn-bar-label"><span>{title}</span><span>{Math.round(total)} h</span></div>
      <Stacked label={`${title}: ${shown.map((k) => `${label(k)} ${hours[k]} h`).join(', ')}`}
        parts={shown.map((k) => ({ key: k, share: hours[k] / total, colour: colour(k), title: `${label(k)}: ${hours[k]} h` }))} />
    </div>
  )
}

export default function PlaceTypes({ data }) {
  const [sleep, setSleep] = useState(true)
  const [shown, setShown] = useState(false)
  if (!data.places.length) return null
  const used = Object.keys(FAMILIES).filter((k) => data.weeks.some((w) => w.hours[k]) || data.legs.some((l) => l.hours[k]))
  return (
    <>
      <div className="tn-bars">
        {data.weeks.map((w) => <Budget key={w.start} title={`Week of ${dayLabel(w.start)}`} hours={w.hours} sleep={sleep} />)}
      </div>
      <Legend items={used.filter((k) => sleep || k !== 'sleep').map((k) => ({ label: label(k), colour: colour(k) }))} />
      <Switch label="Include sleep" checked={sleep} onChange={setSleep} />
      <p className="tn-foot">Time at stops only, so travel is not counted.</p>
      <Fold label="By leg and every place">
        {data.legs.length > 0 && <h3 className="tn-sub">By leg</h3>}
        <div className="tn-bars">
          {data.legs.map((l) => <Budget key={l.start} title={l.name} hours={l.hours} sleep={sleep} />)}
        </div>
        <Button kind="plain" onClick={() => setShown(!shown)}>{shown ? 'Hide places' : `Show all ${data.places.length} places`}</Button>
        {shown && data.places.map((p) => (
          <Link key={p.id} className="tn-more-link" to={`/location/places?place=${p.id}`}>
            <span><span className="tn-legend-dot"><Dot colour={colour(p.family)} /></span>{p.name || 'Unnamed place'}</span>
            <span className="tn-foot">{label(p.family)}, {p.source === 'label' ? 'confirmed' : `guess ${Math.round(p.confidence * 100)}%`}</span>
          </Link>
        ))}
        {data.grouping && (
          <p className="tn-foot">
            {data.grouping.n_places} places fall into {data.grouping.n_groups} groups by how you visit them
            {data.grouping.agreement != null && `, ${Math.round(data.grouping.agreement * 100)}% in step with the week before`}.
          </p>
        )}
      </Fold>
    </>
  )
}
