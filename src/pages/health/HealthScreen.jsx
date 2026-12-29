import { Card, Screen, SectionTabs, Skeleton, StatusLine, STATUS_TONE } from '../../ui'

const tabs = (data) => [
  { to: '/health/today', label: 'Today' },
  { to: '/health/trends', label: 'Trends' },
  { to: '/health/body', label: 'Workouts and mood' },
  { to: '/health/gaps', label: 'Coverage and gaps', badge: data?.gap_count },
  { to: '/health/sources', label: 'Sources' },
  { to: '/review?area=health', label: 'Review', badge: data?.review_count },
]

/**
 * The frame the Health pages share: the one line about the data (from the server), the section tabs, a placeholder
 * while the first answer loads and, if a later refresh fails, the last good page stays.
 */
export default function HealthScreen({ data, error, children }) {
  const line = data?.line
  return (
    <Screen title="Health">
      <div className="tn-page">
        {error ? <StatusLine tone="red">Could not load: {error}</StatusLine>
          : line ? <StatusLine tone={STATUS_TONE[line.status] || 'gray'} to={line.link || undefined}>{line.text}</StatusLine>
            : <StatusLine tone="gray">Loading…</StatusLine>}
        <SectionTabs label="Health" tabs={tabs(data)} />
        {!data && !error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
        {children}
      </div>
    </Screen>
  )
}
