import { Suspense, useState } from 'react'
import { Time } from '../../components/Time'
import { useTime } from '../../contexts/TimeContext'
import { usePolling } from '../../hooks/usePolling'
import InsightList from '../../insights/InsightList'
import { lazyPage } from '../../lazyPage'
import { dayLabel } from '../../time'
import { Button, Card, Pill, Row, Sheet, Skeleton } from '../../ui'
import { FlightSheet } from './FlightSheet'
import { LocationScreen } from './LocationScreen'
import TravelLog from './TravelLog'

// The editor is large and rarely opened, so it loads on its own.
const TravelFileSheet = lazyPage(() => import('./TravelFileSheet'))

/** How the trip has unfolded: each day's journeys, countries, flights and time zones, then the models that describe it. */
export default function TripsPage() {
  const page = usePolling('/api/v1/location/trips', 300000)
  const { day } = useTime()
  const [open, setOpen] = useState(null)      // 'flight' or 'travel'
  const data = page.data

  return (
    <LocationScreen data={data} error={data ? null : page.error}>
      <div className="tn-actions">
        <Button kind="tinted" onClick={() => setOpen('flight')}>Add flight</Button>
        <Button kind="tinted" onClick={() => setOpen('travel')}>Edit travel file</Button>
      </div>
      <TravelLog />
      {!data && !page.error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
      {data && (
        <>
          <Card title="Countries">
            <div className="tn-rows tn-wrap">
              {data.countries.length === 0 && <p className="tn-foot">No country changes recorded yet.</p>}
              {data.countries.map((c) => (
                <Row key={c.id} title={<>{c.country} {c.current && <Pill tone="green">here now</Pill>}</>}
                  sub={c.current ? `Since ${day(c.entered_at)}` : `${day(c.entered_at)} to ${day(c.departed_at)}`}
                  value={`${c.days} day${c.days === 1 ? '' : 's'}`} />
              ))}
            </div>
          </Card>

          <Card title="Flights">
            {data.flight_summary && <p className="tn-foot">{data.flight_summary}</p>}
            <div className="tn-rows tn-wrap">
              {data.flights.length === 0 && <p className="tn-foot">No flights recorded yet.</p>}
              {data.flights.map((f) => (
                <Row key={f.id} title={f.route} value={f.distance}
                  sub={[f.cities, f.departed_at ? dayLabel(f.departed_at) : null, f.duration, f.airline]
                    .filter((x) => x && x !== '—').join(' · ')} />
              ))}
            </div>
          </Card>

          <Card title="Time zone changes">
            <p className="tn-foot">The latest 20.</p>
            <div className="tn-rows tn-wrap">
              {data.timezones.length === 0 && <p className="tn-foot">No time zone changes recorded yet.</p>}
              {data.timezones.map((t) => (
                <Row key={t.at + t.to_tz} title={t.to_tz} value={t.offset}
                  sub={<><Time value={t.at} />{t.from_tz && ` · from ${t.from_tz}`}</>} />
              ))}
            </div>
          </Card>
        </>
      )}
      <InsightList insights={data?.insights} />

      {open === 'flight' && <FlightSheet onClose={() => setOpen(null)} onAdded={page.reload} />}
      {open === 'travel' && (
        <Suspense fallback={<Sheet title="Travel file" onClose={() => setOpen(null)}><Skeleton /></Sheet>}>
          <TravelFileSheet onClose={() => setOpen(null)} />
        </Suspense>
      )}
    </LocationScreen>
  )
}
