import { useState, useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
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
import { Icon, Row, Tile } from '../ui'
import { DESTINATIONS, BAR, MORE, under } from '../menu'
import '../ui/menu.css'

// Clock in the chosen time mode (trip time, UTC or both), updated every 30s
function Clock() {
  const [nowMs, setNowMs] = useState(Date.now())
  const { fmt } = useTime()
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000)
    return () => clearInterval(id)
  }, [])
  return <span className="menu-clock">{fmt(nowMs, { dateless: true })}</span>
}

async function handleLogout() {
  try { await apiFetch('/logout', { method: 'POST' }) } catch { /* the login page shows either way */ }
  window.location.href = '/login'
}

// What every page keeps within reach, at the foot of the sidebar and of the More sheet
function MenuFooter() {
  return (
    <div className="menu-footer">
      <TimeModeSwitch />
      <div className="menu-footer-line">
        <Clock />
        {!DEMO && <button type="button" className="menu-logout" onClick={handleLogout}>Log out</button>}
      </div>
    </div>
  )
}

export function Layout() {
  const links = useServiceLinks()
  const [moreOpen, setMoreOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const { offline, expired, detail, retry } = useBackend()
  const { pathname } = useLocation()

  // The other pages' files, after the first page has had the network to itself for a moment
  useEffect(() => {
    const id = setTimeout(prefetchPages, 2000)
    return () => clearTimeout(id)
  }, [])

  useEffect(() => { setMoreOpen(false) }, [pathname])
  useEffect(() => {
    if (!moreOpen) return
    const onKey = (e) => { if (e.key === 'Escape') setMoreOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [moreOpen])

  const openHelp = () => { setHelpOpen(true); setMoreOpen(false) }
  const moreActive = moreOpen || MORE.some((d) => under(pathname, d.to))

  return (
    <>
      {/* Desktop: all nine */}
      <nav className="tn-menu side-nav" aria-label="Main">
        <div className="side-nav-head">
          <div className="side-nav-name">TravelNet</div>
          <SystemBadge />
        </div>
        <ul>
          {DESTINATIONS.map(({ to, label, icon, end }) => (
            <li key={to}>
              <NavLink to={to} end={end}><Icon name={icon} size={20} />{label}</NavLink>
            </li>
          ))}
          <li className="side-nav-extra">
            <button type="button" onClick={openHelp}><Icon name="help" size={20} />Ask the docs</button>
          </li>
          {links.watchdog && <li>
            <a href={links.watchdog} target="_blank" rel="noopener noreferrer"><Icon name="shield" size={20} />Watchdog</a>
          </li>}
        </ul>
        <MenuFooter />
      </nav>

      <HelpBox open={helpOpen} onClose={() => setHelpOpen(false)} />

      {/* Main content: React Router fills this via <Outlet /> */}
      <main>
        {expired ? <SessionExpired /> : offline ? <BackendOffline onRetry={retry} detail={detail} /> : <PageBoundary path={pathname}><Outlet /></PageBoundary>}
      </main>

      {/* Phone: four on the bottom bar, the rest under More */}
      {moreOpen && (
        <>
          <div className="more-shade" onClick={() => setMoreOpen(false)} />
          <div className="tn-menu more-sheet" role="dialog" aria-label="More">
            <div className="tn-card tn-rows">
              {MORE.map(({ to, label, icon, tone }) => (
                <Row key={to} icon={icon} tone={tone} title={label} to={to} onClick={() => setMoreOpen(false)} />
              ))}
            </div>
            <div className="tn-card tn-rows">
              <Row icon="help" tone="blue" title="Ask the docs" onClick={openHelp} />
              {links.watchdog && <Row icon="shield" tone="gray" title="Watchdog" href={links.watchdog} />}
            </div>
            <div className="tn-card">
              <SystemBadge />
              <MenuFooter />
            </div>
          </div>
        </>
      )}
      <nav className="tn-menu tn-tabbar" aria-label="Main">
        {BAR.map(({ to, label, icon, end }) => (
          <NavLink key={to} to={to} end={end} onClick={() => setMoreOpen(false)}
            className={({ isActive }) => (isActive && !moreOpen ? 'active' : '')}>
            <Icon name={icon} />{label}
          </NavLink>
        ))}
        <button type="button" className={moreActive ? 'active' : ''} aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)}>
          <Icon name="more" />More
        </button>
      </nav>
    </>
  )
}
