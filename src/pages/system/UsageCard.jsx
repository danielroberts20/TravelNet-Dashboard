import { Bar, Card } from '../../ui'
import { tone } from './common'

/** Calls made this month to the services with a quota. */
export default function UsageCard({ usage }) {
  return (
    <Card title="API usage">
      {usage.length === 0 && <p className="tn-foot">No API usage recorded.</p>}
      {usage.map((u) => (
        <div key={u.service} className="tn-item">
          <Bar label={u.service} value={u.value} share={u.share || 0} tone={u.status === 'ok' ? 'blue' : tone(u.status)} />
          <p className="tn-foot">{u.month}: {u.text}</p>
        </div>
      ))}
    </Card>
  )
}
