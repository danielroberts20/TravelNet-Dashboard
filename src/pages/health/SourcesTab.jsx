import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { usePolling } from '../../hooks/usePolling'
import { agoLabel, freshness, STATUS } from '../../hubStatus'

const VARIANT = { [STATUS.OK]: 'green', [STATUS.WARN]: 'yellow', [STATUS.BAD]: 'red', [STATUS.UNKNOWN]: 'dim' }

/** Where the health data comes from: each source and each measurement, with how long since it last reported. */
export default function SourcesTab() {
  const { data, error, loading } = usePolling('/api/health/sources', 300000)
  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load sources: {error}</span></Card>
  if (loading || !data) return <div className="dim">Loading…</div>

  return (
    <div>
      <Card title="Sources" style={{ marginBottom: 18 }}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Source</th><th>Streams</th><th>Rows</th><th>Last data</th></tr></thead>
            <tbody>
              {data.sources.length === 0 && <tr><td colSpan={4} className="dim">No health data yet.</td></tr>}
              {data.sources.map((s) => (
                <tr key={s.source}>
                  <td style={{ color: 'var(--text-hi)' }}>{s.source}</td>
                  <td className="dim">{s.streams.join(', ')}</td>
                  <td className="mono">{s.rows.toLocaleString()}</td>
                  <td><Badge variant={VARIANT[freshness(s.last, 12, 72)]}>{agoLabel(s.last)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Measurements">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Metric</th><th>Unit</th><th>Rows</th><th>Last reading</th></tr></thead>
            <tbody>
              {data.metrics.map((m) => (
                <tr key={`${m.metric}-${m.unit}`}>
                  <td>{m.metric}</td>
                  <td className="dim">{m.unit}</td>
                  <td className="mono">{m.n.toLocaleString()}</td>
                  <td><Badge variant={VARIANT[freshness(m.last, 48, 168)]}>{agoLabel(m.last)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
