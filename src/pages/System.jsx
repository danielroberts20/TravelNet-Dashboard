import { Screen, Row } from '../ui'

// Internal documentation (runbooks), hosted outside the Pi so it stays readable when the Pi is down. It replaces
// the Codex page: when VITE_DOCS_URL is set (in .env.local, git-ignored, before `npm run build`) this page shows
// Docs in Codex's place; without it, Codex stays. The address is kept out of this public repository on purpose.
const DOCS_URL = import.meta.env.VITE_DOCS_URL ?? ''

/** Is everything working: the way in to the system pages. */
export default function System() {
  return (
    <Screen title="System" subtitle="Is everything working?">
      <div className="tn-card tn-rows tn-wrap">
        <Row icon="check" tone="green" title="Status" sub="The verdict, the Pi, restarts, the Compute PC and credit" to="/system/status" />
        <Row icon="shield" tone="gray" title="Watchdog" sub="What it checks, incidents and its log" to="/system/watchdog" />
        <Row icon="list" tone="teal" title="Data health" sub="Is every source arriving and complete?" to="/system/data" />
        <Row icon="calendar" tone="blue" title="Automation" sub="Jobs, logs and the log digest" to="/system/automation" />
        <Row icon="save" tone="green" title="Backups" sub="Status and restore" to="/system/backups" />
        <Row icon="database" tone="teal" title="Database" to="/system/db" />
        <Row icon="gear" tone="gray" title="Config" to="/system/config" />
        {DOCS_URL
          ? <Row icon="book" tone="pink" title="Docs" href={DOCS_URL} />
          : <Row icon="book" tone="pink" title="Codex" sub="Runbooks" to="/system/codex" />}
      </div>
    </Screen>
  )
}
