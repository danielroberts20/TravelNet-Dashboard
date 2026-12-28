import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { DEMO } from './demo'
import DemoGate from './components/DemoGate'
import { BackendProvider } from './contexts/BackendContext'
import { TimeProvider } from './contexts/TimeContext'
import { Layout }       from './components/Layout'
import PageBoundary     from './components/PageBoundary'
import { lazyPage }     from './lazyPage'

// Each page is its own file, fetched when first opened.
const Login         = lazyPage(() => import('./pages/Login'))
const Overview      = lazyPage(() => import('./pages/Overview'))
const Database      = lazyPage(() => import('./pages/Database'))
const DatabaseTable = lazyPage(() => import('./pages/DatabaseTable'))
const Schedule      = lazyPage(() => import('./pages/Schedule'))
const Logs          = lazyPage(() => import('./pages/Logs'))
const Backups       = lazyPage(() => import('./pages/Backups'))
const LocationHub   = lazyPage(() => import('./pages/LocationHub'))
const Health        = lazyPage(() => import('./pages/Health'))
const Tools         = lazyPage(() => import('./pages/Tools'))
const Config        = lazyPage(() => import('./pages/Config'))
const Trevor        = lazyPage(() => import('./pages/Trevor'))
const Codex         = lazyPage(() => import('./pages/Codex'))
const ML            = lazyPage(() => import('./pages/ML'))
const Journal       = lazyPage(() => import('./pages/Journal'))
const Finance       = lazyPage(() => import('./pages/Finance'))
const DesignSample  = lazyPage(() => import('./pages/DesignSample'))

// The real build renders the routes directly; the demo build puts its start screen and session banner around them.
const Gate = ({ children }) => (DEMO ? <DemoGate>{children}</DemoGate> : children)

export default function App() {
  return (
    <BackendProvider>
    <TimeProvider>
    <BrowserRouter>
      <Gate>
      <Routes>
        <Route path="/login" element={DEMO ? <Navigate to="/" replace /> : <PageBoundary><Login /></PageBoundary>} />
        <Route path="/design" element={<PageBoundary><DesignSample /></PageBoundary>} />
        <Route element={<Layout />}>
          <Route path="/"                element={<Overview />} />
          <Route path="/db"              element={<Database />} />
          <Route path="/db/table/:table" element={<DatabaseTable />} />
          <Route path="/crons"           element={<Schedule />} />
          <Route path="/logs"            element={<Logs />} />
          <Route path="/backups"         element={<Backups />} />
          <Route path="/location/:tab?"  element={<LocationHub />} />
          <Route path="/health/:tab?"    element={<Health />} />
          <Route path="/tools"           element={<Tools />} />
          <Route path="/config"          element={<Config />} />
          <Route path="/trevor"          element={<Trevor />} />
          <Route path="/codex"           element={<Codex />} />
          <Route path="/ml"              element={<ML />} />
          <Route path="/places"          element={<Navigate to="/location/places" replace />} />
          <Route path="/journal"         element={<Journal />} />
          <Route path="/finance/:tab?"   element={<Finance />} />
          <Route path="/categories"      element={<Navigate to="/finance/categories" replace />} />
        </Route>
      </Routes>
      </Gate>
    </BrowserRouter>
    </TimeProvider>
    </BackendProvider>
  )
}
