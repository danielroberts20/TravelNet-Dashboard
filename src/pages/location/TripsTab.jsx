import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { Time } from '../../components/Time'
import { usePolling } from '../../hooks/usePolling'
import { minutesLabel } from '../../hubStatus'
import { dayLabel } from '../../time'
import { useTime } from '../../contexts/TimeContext'

/** Countries, flights and timezone changes along the trip. */
export default function TripsTab() {
  const { day } = useTime()
  const { data, error, loading } = usePolling('/api/location/trips', 300000)
  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load trips: {error}</span></Card>
  if (loading || !data) return <div className="dim">Loading…</div>
  const { countries, flights, timezones, flight_km: km } = data

  return (
    <div>
      <Card title="Countries" style={{ marginBottom: 18 }}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Country</th><th>Arrived</th><th>Left</th><th>Days</th></tr></thead>
            <tbody>
              {countries.length === 0 && <tr><td colSpan={4} className="dim">No country changes recorded yet.</td></tr>}
              {countries.map((c) => (
                <tr key={c.id}>
                  <td style={{ color: 'var(--text-hi)' }}>{c.country} {c.current && <Badge variant="green">here now</Badge>}</td>
                  <td className="mono">{day(c.entered_at)}</td>
                  <td className="mono dim">{c.current ? '—' : day(c.departed_at)}</td>
                  <td className="mono">{c.days}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={`Flights${flights.length ? ` · ${flights.length} · about ${km.toLocaleString()} km` : ''}`} style={{ marginBottom: 18 }}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Route</th><th>Departed</th><th>Duration</th><th>Distance</th><th>Airline</th></tr></thead>
            <tbody>
              {flights.length === 0 && <tr><td colSpan={5} className="dim">No flights recorded yet.</td></tr>}
              {flights.map((f) => (
                <tr key={f.id}>
                  <td>
                    <span style={{ color: 'var(--text-hi)' }}>{f.origin_iata} → {f.destination_iata}</span>
                    <div className="dim" style={{ fontSize: 11 }}>{[f.origin_city, f.destination_city].filter(Boolean).join(' → ')}</div>
                  </td>
                  <td className="mono">{f.departed_at ? dayLabel(f.departed_at) : '—'}</td>
                  <td className="mono">{minutesLabel(f.duration_mins)}</td>
                  <td className="mono">{f.distance_km ? `${Math.round(f.distance_km).toLocaleString()} km` : '—'}</td>
                  <td className="dim">{f.airline || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Timezone changes (latest 20)">
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>From</th><th>To</th><th>Offset</th></tr></thead>
            <tbody>
              {timezones.length === 0 && <tr><td colSpan={4} className="dim">No timezone changes recorded yet.</td></tr>}
              {timezones.map((t) => (
                <tr key={t.transitioned_at + t.to_tz}>
                  <td className="mono"><Time value={t.transitioned_at} /></td>
                  <td className="dim">{t.from_tz || '—'}</td>
                  <td>{t.to_tz}</td>
                  <td className="mono">{t.to_offset}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
