import { useSidebarStats } from '../hooks/useSidebarStats'
import { useRestartContainer } from '../hooks/useRestartContainer'
import { useServiceLinks } from '../links'
import { Screen, Card, Row, Button } from '../ui'

// Internal documentation (runbooks), hosted outside the Pi so it stays readable when the Pi is down. It replaces
// the Codex page: when VITE_DOCS_URL is set (in .env.local, git-ignored, before `npm run build`) this page shows
// Docs in Codex's place; without it, Codex stays. The address is kept out of this public repository on purpose.
const DOCS_URL = import.meta.env.VITE_DOCS_URL ?? ''

/** Is everything working: the Pi's status and restarts, and the way in to the system pages. */
export default function System() {
  const stats = useSidebarStats()
  const links = useServiceLinks()
  const { restartContainer, Toast } = useRestartContainer()
  const facts = [
    ['Pi uptime', stats?.piUptime],
    ['App uptime', stats?.appUptime],
    ['Database size', stats?.dbSize],
    ['Pending digest', stats?.pending],
    ['Last location', stats?.lastLocation],
  ]
  return (
    <Screen title="System" subtitle="Is everything working?">
      <div className="tn-grid">
        <Card title="Status">
          <dl className="tn-facts">
            {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
          </dl>
          <div className="tn-actions">
            <Button kind="tinted" onClick={() => restartContainer('travelnet')}>Restart Server</Button>
            <Button kind="tinted" onClick={() => restartContainer('travelnet-dashboard')}>Restart Dashboard</Button>
          </div>
          {links.watchdog && <Row icon="shield" tone="gray" title="Watchdog" href={links.watchdog} />}
        </Card>
        <div className="tn-stack">
          <div className="tn-card tn-rows">
            <Row icon="shield" tone="green" title="Server status" sub="Watchdog, load, Compute PC, usage and backups" to="/system/status" />
            <Row icon="calendar" tone="blue" title="Schedule" sub="Jobs and the log digest" to="/system/schedule" />
            <Row icon="list" tone="indigo" title="Logs" to="/system/logs" />
            <Row icon="save" tone="green" title="Backups" sub="Status and restore" to="/system/backups" />
            <Row icon="database" tone="teal" title="Database" to="/system/db" />
            <Row icon="gear" tone="gray" title="Config" to="/system/config" />
            <Row icon="wrench" tone="orange" title="Tools" sub="Cost of living" to="/system/tools" />
            {DOCS_URL
              ? <Row icon="book" tone="pink" title="Docs" href={DOCS_URL} />
              : <Row icon="book" tone="pink" title="Codex" sub="Runbooks" to="/system/codex" />}
          </div>
        </div>
      </div>
      <Toast />
    </Screen>
  )
}
