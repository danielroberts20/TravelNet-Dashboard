import { usePolling } from '../../hooks/usePolling'
import { Card, Pill, Row, STATUS_TONE } from '../../ui'
import HealthScreen from './HealthScreen'

const count = (n) => `${n.toLocaleString('en-GB')} row${n === 1 ? '' : 's'}`
const Seen = ({ row }) => <Pill tone={STATUS_TONE[row.status] || 'gray'}>{row.ago}</Pill>

/** Where the health data comes from: each source and each measurement, with how long since it last reported. */
export default function SourcesPage() {
  const { data, error } = usePolling('/api/v1/health/sources', 300000)

  return (
    <HealthScreen data={data} error={error}>
      {data && (
        <div className="tn-grid">
          <Card title="Sources">
            {data.sources.length === 0 && <p className="tn-foot">No health data yet.</p>}
            <div className="tn-rows tn-wrap">
              {data.sources.map((s) => <Row key={s.name} title={s.name} sub={`${s.streams} · ${count(s.rows)}`} value={<Seen row={s} />} />)}
            </div>
          </Card>
          <Card title="Measurements">
            {data.metrics.length === 0 && <p className="tn-foot">No measurements yet.</p>}
            <div className="tn-rows tn-wrap">
              {data.metrics.map((m) => <Row key={`${m.name}-${m.unit}`} title={m.name} sub={`${m.unit} · ${count(m.rows)}`} value={<Seen row={m} />} />)}
            </div>
          </Card>
        </div>
      )}
    </HealthScreen>
  )
}
