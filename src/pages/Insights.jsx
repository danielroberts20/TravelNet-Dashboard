import { useParams, Navigate } from 'react-router-dom'
import { usePolling } from '../hooks/usePolling'
import { Card, Screen, SectionTabs, Skeleton, StatusLine, STATUS_TONE } from '../ui'
import ConnectionsTab from './insights/ConnectionsTab'
import FindingsTab from './insights/FindingsTab'
import ModelsTab from './insights/ModelsTab'

const TABS = [
  { to: '/insights', label: 'Findings' },
  { to: '/insights/connections', label: 'Connections' },
  { to: '/insights/models', label: 'Models' },
]

/** The heading the three sections share: one line from the server, then the tabs. */
export function InsightsScreen({ data, error, children }) {
  const line = data?.line
  return (
    <Screen title="Insights" subtitle="What the models say">
      <div className="tn-page">
        {error ? <StatusLine tone="red">Could not load: {error}</StatusLine>
          : line ? <StatusLine tone={STATUS_TONE[line.status] || 'gray'} to={line.link || undefined}>{line.text}</StatusLine>
            : <StatusLine tone="gray">Loading…</StatusLine>}
        <SectionTabs label="Insights" tabs={TABS} />
        {!data && !error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
        {children}
      </div>
    </Screen>
  )
}

export function useInsights(path) {
  const page = usePolling(path, 300000)
  return { data: page.data, error: page.data ? null : page.error }
}

export default function Insights() {
  const { tab } = useParams()
  if (tab === 'connections') return <ConnectionsTab />
  if (tab === 'models') return <ModelsTab />
  if (tab) return <Navigate to="/insights" replace />
  return <FindingsTab />
}
