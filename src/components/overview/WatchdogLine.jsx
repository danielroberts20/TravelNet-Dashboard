import { Link } from 'react-router-dom'
import { usePolling } from '../../hooks/usePolling'
import { Card } from '../Card'

const COLOURS = { ok: 'var(--green)', warn: 'var(--yellow)', bad: 'var(--red)' }

/** One line about the Watchdog on the Status page; the whole story is on its own page. */
export default function WatchdogLine() {
  const { data, error } = usePolling('/api/v1/system/watchdog', 60000)
  const line = data?.line
  return (
    <Card style={{ marginBottom: 0 }}>
      <Link to="/system/watchdog" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: COLOURS[line?.status] || 'var(--text-dim)' }}>
        <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: 'currentColor', flexShrink: 0 }} />
        {line?.text || (error ? 'The Watchdog page could not be loaded' : 'Loading…')}
        <span aria-hidden="true" style={{ marginLeft: 'auto' }}>&#8250;</span>
      </Link>
    </Card>
  )
}
