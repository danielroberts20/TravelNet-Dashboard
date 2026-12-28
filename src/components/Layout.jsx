import { useState, useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useSidebarStats } from '../hooks/useSidebarStats'
import { useRestartContainer } from '../hooks/useRestartContainer'
import { apiFetch } from '../api'
import { DEMO } from '../demo'
import { useServiceLinks } from '../links'
import { useBackend } from '../contexts/BackendContext'
import { BackendOffline, SessionExpired } from './BackendOffline'
import HelpBox from './HelpBox'
import { TimeModeSwitch } from './Time'
import { useTime } from '../contexts/TimeContext'
import SystemBadge from './SystemBadge'
import PageBoundary from './PageBoundary'
import { prefetchPages } from '../lazyPage'

// Grouped: the day-to-day pages first (Overview, then one hub each for Finance, Location and Health, and the Journal),
// then the machine, then the assistants. A `heading` entry is a small label, not a link.
const NAV_LINKS = [
  { to: '/',        icon: '🏠', label: 'Overview',  end: true },
  { heading: 'Data' },
  { to: '/finance', icon: '💳', label: 'Finance' },
  { to: '/location',icon: '📍', label: 'Location' },
  { to: '/health',  icon: '❤️', label: 'Health' },
  { to: '/journal', icon: '📓', label: 'Journal' },
  { heading: 'System' },
  { to: '/db',      icon: '🗄️', label: 'Database' },
  { to: '/crons',   icon: '🗓️', label: 'Schedule' },
  { to: '/logs',    icon: '📜', label: 'Logs' },
  { to: '/backups', icon: '💾', label: 'Backups' },
  { to: '/config',  icon: '⚙️', label: 'Config' },
  { to: '/tools',   icon: '🧰', label: 'Tools' },
  { heading: 'Assistants' },
  { to: '/trevor',  icon: '🤖', label: 'Trevor' },
  { to: '/ml',      icon: '🧠', label: 'Machine Learning' },
  { to: '/codex',   icon: '📚', label: 'Codex' },
]

// Internal documentation (runbooks), hosted outside the Pi so it stays readable when the Pi is down. It replaces
// the Codex page: when VITE_DOCS_URL is set (in .env.local, git-ignored, before `npm run build`) the sidebar shows
// Docs in Codex's place; without it, Codex stays. The address is kept out of this public repository on purpose.
const DOCS_URL = import.meta.env.VITE_DOCS_URL ?? ''

export function Layout() {
  const links = useServiceLinks()
  const [navOpen, setNavOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [nowMs, setNowMs]     = useState(Date.now())
  const { fmt }                      = useTime()
  const stats                        = useSidebarStats()
  const { restartContainer, Toast }  = useRestartContainer()
  const { offline, expired, detail, retry } = useBackend()
  const { pathname } = useLocation()

  // The other pages' files, after the first page has had the network to itself for a moment
  useEffect(() => {
    const id = setTimeout(prefetchPages, 2000)
    return () => clearTimeout(id)
  }, [])

  // Clock in the chosen time mode (trip time, UTC or both) — update every 30s
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000)
    return () => clearInterval(id)
  }, [])
  const time = fmt(nowMs, { dateless: true })

  function closeNav() {
    setNavOpen(false)
  }

  async function handleLogout() {
    try { await apiFetch('/logout', { method: 'POST' }) } catch { /* the login page shows either way */ }
    window.location.href = '/login'
  }

  return (
    <>
      {/* Mobile overlay */}
      {navOpen && (
        <div className="nav-overlay open" onClick={closeNav} />
      )}

      {/* Mobile hamburger */}
      {!navOpen && (
        <button className="hamburger" onClick={() => setNavOpen(true)}>☰</button>
      )}

      {/* Sidebar nav */}
      <nav className={navOpen ? 'open' : ''}>
        <div className="nav-logo">
          <div className="wordmark">TravelNet</div>
          <div className="sub">Admin Dashboard</div>
          <SystemBadge />
        </div>

        <ul className="nav-links">
          {NAV_LINKS.map(({ to, icon, label, end, heading }) => (
            heading ? (
              <li key={heading} className="nav-heading" aria-hidden="true">{heading}</li>
            ) : to === '/codex' && DOCS_URL ? (
              <li key="docs">
                <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" onClick={closeNav}>
                  <span className="icon">📖</span> Docs
                </a>
              </li>
            ) : (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) => isActive ? 'active' : ''}
                  onClick={closeNav}
                >
                  <span className="icon">{icon}</span> {label}
                </NavLink>
              </li>
            )
          ))}
          <li>
            <a href="#ask-the-docs" onClick={e => { e.preventDefault(); setHelpOpen(true); closeNav() }}>
              <span className="icon">❓</span> Ask the docs
            </a>
          </li>
          {links.watchdog && <li>
            <a href={links.watchdog} target="_blank" rel="noopener noreferrer">
              <span className="icon">🐕</span> Watchdog
            </a>
          </li>}
        </ul>

        <div className="nav-footer">
          <TimeModeSwitch />
          {!DEMO && <button
            onClick={handleLogout}
            style={{ background: 'none', border: 'none', padding: '10px 4px',
                     cursor: 'pointer', color: 'var(--text-dim)',
                     fontSize: '11px', fontFamily: 'var(--sans)',
                     minHeight: '44px' }}
          >
            logout
          </button>}
          {!DEMO && <>&nbsp;·&nbsp;</>} {time}

          {/* Mobile-only restart buttons */}
          <div className="mobile-restart" style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <button className="btn btn-ghost" onClick={() => restartContainer('travelnet')}
                    style={{ fontSize: '11px', width: '100%', justifyContent: 'center' }}>
              ↺ Restart Server
            </button>
            <button className="btn btn-ghost" onClick={() => restartContainer('travelnet-dashboard')}
                    style={{ fontSize: '11px', width: '100%', justifyContent: 'center' }}>
              ↺ Restart Dashboard
            </button>
          </div>
        </div>
      </nav>

      <HelpBox open={helpOpen} onClose={() => setHelpOpen(false)} />

      {/* Main content — React Router fills this via <Outlet /> */}
      <main>
        {expired ? <SessionExpired /> : offline ? <BackendOffline onRetry={retry} detail={detail} /> : <PageBoundary path={pathname}><Outlet /></PageBoundary>}
      </main>

      {/* Right sidebar */}
      <aside className="right-sidebar">
        <div>
          <div className="rs-section-title">Quick Stats</div>
          <div className="rs-stat">
            <div className="rs-stat-label">Pi Uptime</div>
            <div className="rs-stat-value">{stats?.piUptime ?? '—'}</div>
          </div>
          <div className="rs-stat">
            <div className="rs-stat-label">App Uptime</div>
            <div className="rs-stat-value">{stats?.appUptime ?? '—'}</div>
          </div>
          <div className="rs-stat">
            <div className="rs-stat-label">DB Size</div>
            <div className="rs-stat-value">{stats?.dbSize ?? '—'}</div>
          </div>
          <div className="rs-stat">
            <div className="rs-stat-label">Pending Digest</div>
            <div className="rs-stat-value" style={{
              color: stats?.pending > 0 ? 'var(--yellow)' : (stats ? 'var(--green)' : undefined),
            }}>
              {stats?.pending ?? '—'}
            </div>
          </div>
          <div className="rs-stat">
            <div className="rs-stat-label">Last Location</div>
            <div className="rs-stat-value">{stats?.lastLocation ?? '—'}</div>
          </div>
        </div>

        <hr className="rs-divider" />

        <div>
          <div className="rs-section-title">Restart</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <button className="btn btn-ghost" onClick={() => restartContainer('travelnet')}
                    style={{ fontSize: '11px', width: '100%', justifyContent: 'center' }}>
              ↺ Server
            </button>
            <button className="btn btn-ghost" onClick={() => restartContainer('travelnet-dashboard')}
                    style={{ fontSize: '11px', width: '100%', justifyContent: 'center' }}>
              ↺ Dashboard
            </button>
          </div>
        </div>
      </aside>

      <Toast />
    </>
  )
}
