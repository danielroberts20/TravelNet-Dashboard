// The daily features the models read, and the tables they write.
import { useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { Time } from '../../components/Time'
import { dayLabel } from '../../time'
import { Bar, Card, Fold, Row, Skeleton } from '../../ui'

const DOMAINS = [['location', 'Location'], ['health', 'Health'], ['ml', 'ML outputs']]

export function useData(path) {
  const [state, setState] = useState({ data: null, error: '' })
  useEffect(() => {
    apiJson(path)
      .then((d) => { if (d.error) throw new Error(d.error); setState({ data: d, error: '' }) })
      .catch((e) => setState({ data: null, error: e.message }))
  }, [path])
  return state
}

/** The last seven values, oldest first; a gap breaks the line. */
function Spark({ values = [] }) {
  const nums = values.filter((v) => typeof v === 'number')
  if (!nums.length) return null
  const min = Math.min(...nums), range = Math.max(...nums) - min || 1
  const at = (v, i) => [3 + i * (114 / Math.max(values.length - 1, 1)), 27 - ((v - min) / range) * 24]
  return (
    <svg viewBox="0 0 120 30" width="120" height="30" role="img" aria-label="Last seven days">
      {values.map((v, i) => {
        if (typeof v !== 'number') return null
        const [x, y] = at(v, i)
        const next = typeof values[i + 1] === 'number' ? at(values[i + 1], i + 1) : null
        return (
          <g key={i}>
            {next && <line x1={x} y1={y} x2={next[0]} y2={next[1]} stroke="var(--tn-blue)" strokeWidth="2" />}
            <circle cx={x} cy={y} r="2" fill="var(--tn-blue)" />
          </g>
        )
      })}
    </svg>
  )
}

function Feature({ feature }) {
  const share = feature.coverage_pct
  const words = 'top_values' in feature
    ? (feature.top_values.length ? feature.top_values.map((t) => `${t.value} ×${t.count}`).join(', ') : 'No values yet')
    : feature.mean !== null ? `min ${feature.min}, average ${feature.mean}, max ${feature.max}` : 'No values yet'
  return (
    <div className="tn-item">
      <Bar label={feature.column} value={`${share}% of days`} share={share / 100}
        tone={share === 0 ? 'gray' : share < 50 ? 'orange' : 'green'} />
      <p className="tn-foot">{words}</p>
      <Spark values={feature.recent} />
    </div>
  )
}

export function FeaturePipeline() {
  const { data, error } = useData('/api/ml/daily-summary-features')
  const features = data?.features
  return (
    <Card title="Daily features the models use">
      {error && <p className="tn-note tn-tone-red">{error}</p>}
      {!data && !error && <Skeleton />}
      {features && features.length === 0 && <p className="tn-note">No model columns in the daily summary yet.</p>}
      {features && features.length > 0 && DOMAINS.map(([key, label]) => {
        const group = features.filter((f) => f.domain === key)
        return group.length > 0 && (
          <Fold key={key} label={label} note={`${group.length} columns`}>
            <div>{group.map((f) => <Feature key={f.column} feature={f} />)}</div>
          </Fold>
        )
      })}
    </Card>
  )
}

export function MlTables() {
  const { data, error } = useData('/api/ml/tables')
  const tables = data?.tables
  const rows = (tables || []).reduce((sum, t) => sum + (t.row_count || 0), 0)
  return (
    <Card title="Model output tables">
      {error && <p className="tn-note tn-tone-red">{error}</p>}
      {!data && !error && <Skeleton />}
      {tables && tables.length === 0 && <p className="tn-note">No ml_ tables found.</p>}
      {tables && tables.length > 0 && (
        <Fold label="Tables" note={`${tables.length} with ${rows.toLocaleString()} rows`}>
          <div className="tn-rows tn-wrap">
            {tables.map((t) => (
              <Row key={t.name} to={`/system/db/table/${encodeURIComponent(t.name)}`}
                title={t.type === 'view' ? `${t.name} (view)` : t.name}
                sub={(
                  <>
                    {t.row_count ? `${t.row_count.toLocaleString()} rows` : 'Awaiting data'}
                    {t.row_count > 0 && t.date_range && `, ${dayLabel(t.date_range.min)} to ${dayLabel(t.date_range.max)}`}
                    {t.last_updated && <>. Updated <Time value={t.last_updated} /></>}
                    <span className="tn-cell-note">{t.cols.join(', ')}</span>
                  </>
                )} />
            ))}
          </div>
        </Fold>
      )}
    </Card>
  )
}
