import { usePolling } from '../../hooks/usePolling'
import { useRestartContainer } from '../../hooks/useRestartContainer'
import { Bar, Button, Card, Fold, Pill, Skeleton } from '../../ui'
import { tone } from './common'

const RESTARTS = [
  ['travelnet', 'Restart Server', 'Restart the TravelNet server now? Uploads are refused until it is back.'],
  ['travelnet-dashboard', 'Restart Dashboard', 'Restart the Dashboard now? This page reloads in a few seconds.'],
]

const Figure = ({ row }) => <Bar label={row.label} value={row.value} share={row.share || 0} tone={row.status === 'ok' ? 'blue' : tone(row.status)} />

/** The Pi: live load, disks and temperatures, its uptimes, and the two restarts. */
export default function PiCard({ facts }) {
  const { data, error } = usePolling('/api/v1/system/pi', 5000)
  const { restartContainer, Toast } = useRestartContainer()
  return (
    <Card title="The Pi">
      {error && <p className="tn-note tn-tone-red">The live figures could not be read.</p>}
      {!data && !error && <><Skeleton /><Skeleton width="70%" /></>}
      {data && (
        <>
          <div className="tn-bars">{[...data.bars, ...data.temperatures].map((b) => <Figure key={b.key} row={b} />)}</div>
          {data.drives_note && <p className="tn-foot">{data.drives_note}</p>}
          {data.drives.length > 0 && (
            <Fold label="Drive health" note={data.drives.map((d) => `${d.name} ${d.health.toLowerCase()}`).join(', ')}>
              {data.drives.map((d) => (
                <div key={d.key} className="tn-item">
                  <p className="tn-bar-label"><span>{d.name}</span><Pill tone={tone(d.status)}>{d.health}</Pill></p>
                  <p className="tn-foot">{d.facts.join(' · ')}</p>
                </div>
              ))}
            </Fold>
          )}
        </>
      )}
      {facts && (
        <dl className="tn-facts">
          {facts.map((f) => (
            <div key={f.key}>
              <dt>{f.label}{f.note && <span className="tn-row-sub">{f.note}</span>}</dt>
              <dd className={f.status ? `tn-tone-text tn-tone-${tone(f.status)}` : undefined}>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="tn-actions">
        {RESTARTS.map(([name, label, ask]) => (
          <Button key={name} kind="tinted" onClick={() => { if (window.confirm(ask)) restartContainer(name) }}>{label}</Button>
        ))}
      </div>
      <Toast />
    </Card>
  )
}
