import { Navigate, useParams } from 'react-router-dom'
import { useServiceLinks } from '../../links'
import { Row, Screen, SectionTabs } from '../../ui'
import { BackLink } from './common'
import DigestPage from './DigestPage'
import JobsPage from './JobsPage'
import LogsPage from './LogsPage'

const TABS = [
  { to: '/system/automation', label: 'Jobs' },
  { to: '/system/automation/logs', label: 'Logs' },
  { to: '/system/automation/digest', label: 'Digest' },
]
const PAGES = { logs: LogsPage, digest: DigestPage }

/** What runs by itself: the scheduled jobs, the logs and the log digest. */
export default function Automation() {
  const { tab } = useParams()
  const links = useServiceLinks()
  if (tab && !PAGES[tab]) return <Navigate to="/system/automation" replace />
  const Page = tab ? PAGES[tab] : JobsPage
  return (
    <Screen title="Automation">
      <div className="tn-page">
        <BackLink />
        <SectionTabs label="Automation" tabs={TABS} />
        <Page />
        {!tab && links.prefect && (
          <div className="tn-card tn-rows">
            <Row icon="calendar" tone="blue" title="Open the Prefect UI" href={`${links.prefect}/deployments`} />
          </div>
        )}
      </div>
    </Screen>
  )
}
