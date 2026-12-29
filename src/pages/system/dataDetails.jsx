import { usePolling } from '../../hooks/usePolling'
import { dayLabel } from '../../time'
import { Pill, Row, Skeleton, STATUS_TONE } from '../../ui'

/** Loads one row's detail and shows a placeholder or the reason it could not. */
export function useDetail(path, every) {
  const { data, error, reload } = usePolling(path, every)
  const waiting = !data && (error ? <p className="tn-foot">Could not load: {error}</p> : <><Skeleton /><Skeleton width="70%" /></>)
  return { data, reload, waiting }
}

const count = (n) => `${n.toLocaleString('en-GB')} row${n === 1 ? '' : 's'}`
const Seen = ({ row }) => <Pill tone={STATUS_TONE[row.status] || 'gray'}>{row.ago}</Pill>

/** Each device and each measurement, with how long since it last reported. */
export function HealthDetail() {
  const { data, waiting } = useDetail('/api/v1/health/sources', 300000)
  if (!data) return waiting
  return (
    <>
      <h3 className="tn-headline">Devices</h3>
      {data.sources.length === 0 && <p className="tn-foot">No health data yet.</p>}
      <div className="tn-rows tn-wrap">
        {data.sources.map((s) => <Row key={s.name} title={s.name} sub={`${s.streams} · ${count(s.rows)}`} value={<Seen row={s} />} />)}
      </div>
      <h3 className="tn-headline">Measurements</h3>
      {data.metrics.length === 0 && <p className="tn-foot">No measurements yet.</p>}
      <div className="tn-rows tn-wrap">
        {data.metrics.map((m) => <Row key={`${m.name}-${m.unit}`} title={m.name} sub={`${m.unit} · ${count(m.rows)}`} value={<Seen row={m} />} />)}
      </div>
    </>
  )
}

/** Each bank feed account: its state, when it synced and how long its consent lasts. */
export function BankDetail() {
  const { data, waiting } = useDetail('/api/v1/finance/sources', 60000)
  if (!data) return waiting
  return (
    <div className="tn-rows tn-wrap">
      {data.accounts.length === 0 && <p className="tn-foot">No bank feed accounts found yet.</p>}
      {data.accounts.map((a) => (
        <Row key={a.id} title={a.title}
          value={<Pill tone={STATUS_TONE[a.status] || 'gray'}>{a.status_label}</Pill>}
          sub={<>
            {[a.kind, a.sandbox && 'sandbox', `mode ${a.mode}`, a.synced && `synced ${a.synced}`].filter(Boolean).join(' · ')}
            <span className="tn-cell-note">
              {[a.newest_day && `Newest ${dayLabel(a.newest_day)}`, (a.mode === 'shadow' || a.shadow_rows > 0) && `${a.shadow_rows} shadow rows`]
                .filter(Boolean).join(' · ')}
            </span>
            {a.consent && <span className={`tn-cell-note${a.consent_status === 'ok' ? '' : ` tn-tone-text tn-tone-${STATUS_TONE[a.consent_status]}`}`}>{a.consent}</span>}
            {a.error && <span className="tn-cell-note tn-tone-text tn-tone-red">{a.error}</span>}
          </>} />
      ))}
    </div>
  )
}

/** Transactions by source: rows, the newest one, the last upload and the state of its backup. */
export function UploadsDetail() {
  const { data, waiting } = useDetail('/api/v1/finance/sources', 60000)
  if (!data) return waiting
  return (
    <div className="tn-rows tn-wrap">
      {data.sources.length === 0 && <p className="tn-foot">No transactions yet.</p>}
      {data.sources.map((s) => (
        <Row key={s.source} title={s.source}
          value={s.backup && <Pill tone={STATUS_TONE[s.backup.status]}>{s.backup.label}</Pill>}
          sub={<>
            {[s.rows_text, s.newest_day && `newest ${dayLabel(s.newest_day)}`].filter(Boolean).join(' · ')}
            <span className="tn-cell-note">
              {[s.uploaded ? `Uploaded ${s.uploaded}` : 'No uploads', s.covered_to && `covered to ${dayLabel(s.covered_to)}`]
                .filter(Boolean).join(' · ')}
            </span>
          </>} />
      ))}
    </div>
  )
}
