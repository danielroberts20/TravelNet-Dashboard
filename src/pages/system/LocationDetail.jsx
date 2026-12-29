import { Link } from 'react-router-dom'
import { Time } from '../../components/Time'
import { DayChart, Legend, Pill, Row } from '../../ui'
import { useDetail } from './dataDetails'

const SERIES = [{ key: 'overland', label: 'Overland', tone: 'teal' }, { key: 'shortcuts', label: 'Shortcuts', tone: 'indigo' }]

function Unnamed({ places }) {
  if (places.length === 0) return <p className="tn-foot">Every visited place has a name.</p>
  return (
    <div className="tn-rows tn-wrap">
      {places.map((p) => (
        <Row key={p.id} title={p.near} sub={p.detail} value="Name it" to={`/location/places?place=${p.id}`} />
      ))}
    </div>
  )
}

/** Visited places with no name, each opening in Places to be named. */
export function UnnamedDetail() {
  const { data, waiting } = useDetail('/api/v1/data-health/location', 120000)
  if (!data) return waiting
  return <Unnamed places={data.unnamed} />
}

/** Fixes per day, silences with a likely reason, noisy fixes and the places still to be looked up or named. */
export default function LocationDetail() {
  const { data, waiting } = useDetail('/api/v1/data-health/location', 120000)
  if (!data) return waiting
  return (
    <>
      <h3 className="tn-headline">{data.days_title}</h3>
      {data.days.length === 0 ? <p className="tn-foot">No fixes in this period.</p> : (
        <>
          <DayChart kind="bars" series={SERIES} points={data.days} label={data.days_title} />
          <Legend items={SERIES} />
        </>
      )}
      <h3 className="tn-headline">{data.gaps_title}</h3>
      <p className="tn-foot">{data.gaps_summary}</p>
      <div className="tn-rows tn-wrap">
        {data.gaps.map((g) => (
          <Row key={g.at} title={<Time value={g.at} />} sub={`Silent for ${g.length}`} value={<Pill tone={g.tone}>{g.reason}</Pill>} />
        ))}
      </div>
      <h3 className="tn-headline">{data.noise_title}</h3>
      <p className="tn-foot">{data.noise_summary}</p>
      <div className="tn-rows tn-wrap">
        {data.noise.map((n) => <Row key={n.label} title={n.label} value={n.value} />)}
      </div>
      <h3 className="tn-headline">Visited places with no name</h3>
      <Unnamed places={data.unnamed} />
      <p className="tn-foot">{data.backlog}. <Link to="/review?area=location">Location questions are in Review</Link>.</p>
    </>
  )
}
