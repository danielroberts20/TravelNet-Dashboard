import { Link } from 'react-router-dom'
import { STATUS } from '../../hubStatus'

const DOT = {
  [STATUS.OK]: 'var(--green)',
  [STATUS.WARN]: 'var(--yellow)',
  [STATUS.BAD]: 'var(--red)',
  [STATUS.UNKNOWN]: 'var(--text-dim)',
}

/** One card per domain hub: a coloured dot for the worst of its headline lines, the lines, and a link to the hub. */
export default function DomainCards({ cards }) {
  return (
    <>
      <div style={{ marginBottom: 8 }}><span className="card-title">Finance, Location and Health</span></div>
      <div className="grid grid-3" style={{ marginBottom: 24 }}>
        {cards.map((c) => (
          <Link key={c.key} to={c.link} style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="stat" style={{ height: '100%', borderLeft: `3px solid ${DOT[c.status]}` }}>
              <div className="stat-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: DOT[c.status], display: 'inline-block' }} />
                {c.title}
                <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{c.status}</span>
                <span className="dim" style={{ marginLeft: 'auto' }} aria-hidden>→</span>
              </div>
              {c.lines.length === 0 && <div className="dim" style={{ marginTop: 8, fontSize: 12 }}>Loading…</div>}
              {c.lines.map((l) => (
                <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 12 }}>
                  <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: DOT[l.status], flexShrink: 0 }} />
                  <span className="dim" style={{ minWidth: 96 }}>{l.label}</span>
                  <span style={{ color: 'var(--text-hi)', fontFamily: 'var(--mono)' }}>{l.headline}</span>
                </div>
              ))}
            </div>
          </Link>
        ))}
      </div>
    </>
  )
}
