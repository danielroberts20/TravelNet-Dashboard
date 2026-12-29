import { Link, NavLink } from 'react-router-dom'
import { STATUS } from '../../hubStatus'

const DOT = {
  [STATUS.OK]: 'var(--green)',
  [STATUS.WARN]: 'var(--yellow)',
  [STATUS.BAD]: 'var(--red)',
  [STATUS.UNKNOWN]: 'var(--text-dim)',
}

/** Page title, one-line blurb and the tab bar shared by every hub. Tabs are routes: `${base}/${tab.key}`. */
export function HubHeader({ title, blurb, base, tabs }) {
  return (
    <>
      <div className="page-header">
        <h1>{title}</h1>
        {blurb && <p>{blurb}</p>}
      </div>
      <div role="tablist" style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
        {tabs.map((t) => (
          <NavLink key={t.key} to={t.to && t.to.startsWith('/review') ? t.to : `${base}/${t.key}`} role="tab" end
                   className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}>
            {t.label}
            {t.badge > 0 && (
              <span className="badge badge-yellow" style={{ marginLeft: 8 }}>{t.badge}</span>
            )}
          </NavLink>
        ))}
      </div>
    </>
  )
}

/** One liveness/readiness card: a coloured dot, what it measures, the headline and a line of detail. */
export function ReadinessCard({ label, status = STATUS.UNKNOWN, value, sub, to }) {
  const body = (
    <div className="stat" style={{ height: '100%', borderLeft: `3px solid ${DOT[status]}` }}>
      <div className="stat-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: DOT[status], display: 'inline-block' }} />
        {label}
        <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{status}</span>
      </div>
      <div className="stat-value" style={{ fontSize: 17, lineHeight: 1.3 }}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
  return to ? <Link to={to} style={{ textDecoration: 'none', color: 'inherit' }}>{body}</Link> : body
}

/** A responsive row of readiness cards. `cards` is [{ key, label, status, value, sub, to }]. */
export function ReadinessStrip({ cards }) {
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', marginBottom: 20 }}>
      {cards.map(({ key, ...c }) => <ReadinessCard key={key} {...c} />)}
    </div>
  )
}
