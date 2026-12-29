import { usePolling } from '../../hooks/usePolling'
import InsightList from '../../insights/InsightList'
import { Card, Skeleton } from '../../ui'
import { LocationScreen } from './LocationScreen'

/** What is unusual or typical: the models that compare a day with the days before it. */
export default function PatternsPage() {
  const page = usePolling('/api/v1/location/patterns', 300000)
  return (
    <LocationScreen data={page.data} error={page.data ? null : page.error}>
      {!page.data && !page.error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
      <InsightList insights={page.data?.insights} />
    </LocationScreen>
  )
}
