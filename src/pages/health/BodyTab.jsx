import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { Time } from '../../components/Time'
import { usePolling } from '../../hooks/usePolling'
import { humanize, minutesLabel, signedLinePoints } from '../../hubStatus'

const MOOD_BADGE = (v) => (v > 0.2 ? 'green' : v < -0.2 ? 'red' : 'dim')

/** Workouts (recent list and 30-day totals by type) and mood entries with their trend. */
export default function BodyTab() {
  const { data, error, loading } = usePolling('/api/health/body', 120000)
  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load workouts and mood: {error}</span></Card>
  if (loading || !data) return <div className="dim">Loading…</div>
  const { workouts, types, mood, mood_avg_14d: avg } = data
  const series = [...mood].reverse().map((m) => m.valence)

  return (
    <div>
      <div className="grid grid-2" style={{ marginBottom: 18 }}>
        <Card title="Last 30 days by type">
          {types.length === 0 && <span className="dim">No workouts in this period.</span>}
          {types.map((t) => (
            <div key={t.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0' }}>
              <span>{t.name} <span className="dim">× {t.n}</span></span>
              <span className="mono">{minutesLabel(t.minutes)}{t.km ? ` · ${t.km} km` : ''}</span>
            </div>
          ))}
        </Card>
        <Card title={`Mood${avg != null ? ` · 14-day average ${avg > 0 ? '+' : ''}${avg}` : ''}`}>
          {series.length < 2 ? <span className="dim">Not enough entries for a trend yet.</span> : (
            <svg viewBox="0 0 240 48" preserveAspectRatio="none" role="img" aria-label="Mood trend" style={{ width: '100%', height: 90 }}>
              <polyline points={signedLinePoints(series)} fill="none" stroke="var(--accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          <div className="dim" style={{ fontSize: 11 }}>Latest {series.length} entries, oldest on the left. Up is more pleasant.</div>
        </Card>
      </div>

      <Card title="Recent workouts" style={{ marginBottom: 18 }}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Type</th><th>Duration</th><th>Distance</th><th>Heart rate</th></tr></thead>
            <tbody>
              {workouts.length === 0 && <tr><td colSpan={5} className="dim">No workouts recorded yet.</td></tr>}
              {workouts.map((w) => (
                <tr key={w.id}>
                  <td className="mono"><Time value={w.start_ts} /></td>
                  <td>{w.name}{w.is_indoor ? <span className="dim"> · indoor</span> : null}</td>
                  <td className="mono">{minutesLabel(w.duration_s / 60)}</td>
                  <td className="mono">{w.distance_m ? `${(w.distance_m / 1000).toFixed(1)} km` : '—'}</td>
                  <td className="mono">{w.hr_avg ? `${Math.round(w.hr_avg)} avg${w.hr_max ? ` · ${Math.round(w.hr_max)} max` : ''}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Mood entries">
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Kind</th><th>Feeling</th><th>Labels</th></tr></thead>
            <tbody>
              {mood.length === 0 && <tr><td colSpan={4} className="dim">No mood entries yet.</td></tr>}
              {mood.map((m) => (
                <tr key={m.id}>
                  <td className="mono"><Time value={m.start_ts} /></td>
                  <td className="dim">{humanize(m.kind)}</td>
                  <td><Badge variant={MOOD_BADGE(m.valence)}>{humanize(m.classification)}</Badge> <span className="mono dim">{m.valence > 0 ? '+' : ''}{m.valence.toFixed(2)}</span></td>
                  <td className="dim">{m.labels.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
