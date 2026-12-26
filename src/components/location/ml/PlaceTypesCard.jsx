import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../../api'
import { dayLabel } from '../../../time'
import { Card } from '../../Card'

const FAMILIES = {
  sleep: ['Sleep', '#6b7fd7'], food: ['Food and drink', '#e0913c'], shopping: ['Shopping', '#c76bb0'],
  transport: ['Transport', '#8a94a6'], outdoors: ['Outdoors and exercise', '#4caf72'], culture: ['Culture', '#d9c04a'],
  work: ['Work', '#d9605a'], social: ['Seeing people', '#43b3c4'], other: ['Something else', '#9c7a5b'],
  unknown: ['Unknown', 'var(--border)'],
}
const dim = { color: 'var(--text-dim)', fontSize: 12 }
const heading = { ...dim, fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '18px 0 8px' }
const label = (key) => FAMILIES[key]?.[0] || key
const colour = (key) => FAMILIES[key]?.[1] || 'var(--border)'

function Budget({ title, hours, sleep }) {
  const shown = Object.keys(FAMILIES).filter((k) => hours[k] && (sleep || k !== 'sleep'))
  const total = shown.reduce((sum, k) => sum + hours[k], 0)
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 6 }}>
      <span style={{ ...dim, width: 120, flexShrink: 0 }}>{title}</span>
      <div style={{ display: 'flex', flex: 1, height: 14, borderRadius: 4, overflow: 'hidden' }}>
        {shown.map((k) => (
          <div key={k} title={`${label(k)}: ${hours[k]} h`} style={{ width: `${(hours[k] / total) * 100}%`, background: colour(k) }} />
        ))}
      </div>
      <span style={{ ...dim, width: 52, textAlign: 'right', flexShrink: 0 }}>{Math.round(total)} h</span>
    </div>
  )
}

/** Place types: what each place is, and where the time at stops went. */
export default function PlaceTypesCard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [sleep, setSleep] = useState(true)
  const [places, setPlaces] = useState(false)

  useEffect(() => {
    apiJson('/api/location/ml/place_types')
      .then((d) => { if (d.error) throw new Error(d.error); setData(d) })
      .catch((e) => setError(e.message))
  }, [])

  const answered = data?.places.filter((p) => p.source === 'label').length || 0
  const used = Object.keys(FAMILIES).filter((k) => data?.weeks.some((w) => w.hours[k]) || data?.legs.some((l) => l.hours[k]))
  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>Where the time goes</div>
        {data?.status?.mode === 'shadow' && <span className="badge badge-dim">shadow</span>}
        <span style={dim}>{data?.status?.reason}</span>
      </div>
      {error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Could not load: {error}</div>}
      {!error && !data && <div style={{ ...dim, marginTop: 10 }}>Loading…</div>}
      {data && data.places.length === 0 && <div style={{ ...dim, marginTop: 10 }}>No place types yet.</div>}
      {data && data.places.length > 0 && (
        <>
          <div style={{ ...dim, marginTop: 8 }}>
            {answered} of {data.places.length} places confirmed by you, the rest guessed. Time at stops only, so travel is
            not counted. Answer more in <Link to="/location/review">Review</Link>.
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={heading}>By week</div>
            <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto', marginTop: 10 }} onClick={() => setSleep(!sleep)}>
              {sleep ? 'Hide sleep' : 'Show sleep'}
            </button>
          </div>
          {data.weeks.map((w) => <Budget key={w.start} title={dayLabel(w.start)} hours={w.hours} sleep={sleep} />)}
          {data.legs.length > 0 && <div style={heading}>By leg</div>}
          {data.legs.map((l) => <Budget key={l.start} title={l.name} hours={l.hours} sleep={sleep} />)}
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 10 }}>
            {used.filter((k) => sleep || k !== 'sleep').map((k) => (
              <span key={k} style={dim}><span aria-hidden style={{ color: colour(k) }}>● </span>{label(k)}</span>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={() => setPlaces(!places)}>
            {places ? 'Hide places' : `Show all ${data.places.length} places`}
          </button>
          {places && data.places.map((p) => (
            <div key={p.id} style={{ display: 'flex', gap: 10, padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
              <span aria-hidden style={{ color: colour(p.family) }}>●</span>
              <Link to={`/location/places?place=${p.id}`} style={{ color: 'var(--text-hi)' }}>{p.name}</Link>
              <span style={{ ...dim, marginLeft: 'auto' }}>
                {label(p.family)}, {p.source === 'label' ? 'confirmed' : `guess ${Math.round(p.confidence * 100)}%`}
              </span>
            </div>
          ))}
          {data.grouping && (
            <div style={{ ...dim, marginTop: 8 }}>
              {data.grouping.n_places} places fall into {data.grouping.n_groups} groups by how you visit them
              {data.grouping.agreement != null && `, ${Math.round(data.grouping.agreement * 100)}% in step with the week before`}.
            </div>
          )}
        </>
      )}
    </Card>
  )
}
