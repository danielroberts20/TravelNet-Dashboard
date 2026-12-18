import { useState } from 'react'
import { useSystemStatus } from '../hooks/useSystemStatus'
import { agoLabel } from '../hubStatus'

const LABEL = { ok: 'All good', amber: 'Something is late', red: 'Needs attention' }
const DOT = { ok: 'var(--green)', amber: 'var(--yellow)', red: 'var(--red)' }

/** A quiet "System OK?" line under the wordmark; tap for the per-source list. Silent while loading or unreachable. */
export default function SystemBadge() {
  const status = useSystemStatus()
  const [open, setOpen] = useState(false)
  if (!status) return null
  const asOf = status.as_of ? new Date(status.as_of).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
  return (
    <div className="system-badge">
      <button type="button" className="system-badge-btn" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="system-dot" style={{ background: DOT[status.state] || 'var(--text-dim)' }} />
        {LABEL[status.state] || 'Status unknown'}{status.state === 'ok' && asOf ? ` as of ${asOf}` : ''}
      </button>
      {open && (
        <ul className="system-badge-list">
          {status.sources.map(s => (
            <li key={s.key}>
              <span className="system-dot" style={{ background: DOT[s.state] || 'var(--text-dim)' }} />
              {s.label}
              <span className="system-badge-age">{s.last_seen ? agoLabel(s.last_seen) : 'not seen yet'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
