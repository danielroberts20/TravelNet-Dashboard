import { usePolling } from '../hooks/usePolling'
import { Screen, Row } from '../ui'

const QUEUES = [
  { key: 'finance',  title: 'Finance',  icon: 'wallet', tone: 'green', to: '/finance/review' },
  { key: 'location', title: 'Location', icon: 'pin',    tone: 'teal',  to: '/location/review' },
  { key: 'health',   title: 'Health',   icon: 'heart',  tone: 'pink',  to: '/health/review' },
]

/** One way in to the review queues, until they become a single list. */
export default function Review() {
  const { data } = usePolling('/api/review-queue/counts', 30000)
  const waiting = (key) => {
    if (!data) return '…'
    const n = data[key]?.total || 0
    return n ? `${n} to review` : 'Nothing waiting'
  }
  return (
    <Screen title="Review" subtitle="What needs an answer?">
      <div className="tn-card tn-rows">
        {QUEUES.map((q) => <Row key={q.key} icon={q.icon} tone={q.tone} title={q.title} to={q.to} value={waiting(q.key)} />)}
        <Row icon="check" tone="blue" title="Category check" sub="Sample transactions and past answers" to="/finance/categories" />
      </div>
    </Screen>
  )
}
