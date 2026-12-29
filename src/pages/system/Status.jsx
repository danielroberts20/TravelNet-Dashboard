import { apiJson } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { Card, Row, Screen, Skeleton, StatusLine } from '../../ui'
import { BackLink, tone } from './common'
import ComputeCard from './ComputeCard'
import CreditCard from './CreditCard'
import PiCard from './PiCard'
import UsageCard from './UsageCard'

/** Is everything working: the verdict, what needs a look, then the Pi, the Compute PC, credit and usage. */
export default function Status() {
  const { data, error, reload } = usePolling('/api/v1/system/status', 60000)
  // A balance was just entered: drop the server's kept figure, then read the page again.
  const creditSaved = async () => {
    await apiJson('/api/v1/system/status?fresh=1').catch(() => {})
    reload()
  }
  return (
    <Screen title="Status" subtitle="Is everything working?">
      <div className="tn-page">
        <BackLink />
        {error && <StatusLine tone="red">Could not load: {error}</StatusLine>}
        {!data && !error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
        {data && (
          <>
            <Card title={data.verdict.title} tone={tone(data.verdict.status)}><p>{data.verdict.text}</p></Card>
            {data.attention.length > 0 && (
              <Card title="Needs a look">
                {data.attention.map((i) => <StatusLine key={i.key} tone={tone(i.severity)} to={i.link}>{i.text}</StatusLine>)}
              </Card>
            )}
          </>
        )}
        <div className="tn-grid">
          <div className="tn-stack">
            <PiCard facts={data?.facts} />
            <ComputeCard />
          </div>
          <div className="tn-stack">
            {data && (
              <div className="tn-card tn-rows tn-wrap">
                <Row icon="shield" tone={tone(data.watchdog.status)} title="Watchdog" sub={data.watchdog.text} to={data.watchdog.link} />
                <Row icon="save" tone={tone(data.backups.status)} title="Backups" sub={data.backups.text} to={data.backups.link} />
                <Row icon="database" tone="teal" title="Database tables" sub="Browse, download and prune" to="/system/db" />
              </div>
            )}
            {data?.credit && <CreditCard credit={data.credit} onSaved={creditSaved} />}
            {data && <UsageCard usage={data.usage} />}
          </div>
        </div>
      </div>
    </Screen>
  )
}
