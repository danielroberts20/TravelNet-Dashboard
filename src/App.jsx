import { BrowserRouter, Routes, Route, Navigate, generatePath, useLocation, useParams } from 'react-router-dom'
import { DEMO } from './demo'
import DemoGate from './components/DemoGate'
import { BackendProvider } from './contexts/BackendContext'
import { TimeProvider } from './contexts/TimeContext'
import { Layout }       from './components/Layout'
import PageBoundary     from './components/PageBoundary'
import { lazyPage }     from './lazyPage'

// Each page is its own file, fetched when first opened.
const Login         = lazyPage(() => import('./pages/Login'))
const Today         = lazyPage(() => import('./pages/Today'))
const Status        = lazyPage(() => import('./pages/system/Status'))
const Database      = lazyPage(() => import('./pages/Database'))
const DatabaseTable = lazyPage(() => import('./pages/DatabaseTable'))
const Automation    = lazyPage(() => import('./pages/system/Automation'))
const Backups       = lazyPage(() => import('./pages/Backups'))
const LocationHub   = lazyPage(() => import('./pages/LocationHub'))
const Health        = lazyPage(() => import('./pages/Health'))
const Config        = lazyPage(() => import('./pages/Config'))
const Trevor        = lazyPage(() => import('./pages/Trevor'))
const Codex         = lazyPage(() => import('./pages/Codex'))
const Insights      = lazyPage(() => import('./pages/Insights'))
const Journal       = lazyPage(() => import('./pages/Journal'))
const Finance       = lazyPage(() => import('./pages/Finance'))
const DesignSample  = lazyPage(() => import('./pages/DesignSample'))
const Review        = lazyPage(() => import('./pages/Review'))
const System        = lazyPage(() => import('./pages/System'))
const Watchdog      = lazyPage(() => import('./pages/Watchdog'))
const DataHealth    = lazyPage(() => import('./pages/system/DataHealth'))

// The real build renders the routes directly; the demo build puts its start screen and session banner around them.
const Gate = ({ children }) => (DEMO ? <DemoGate>{children}</DemoGate> : children)

// An old address: go to the new one, keeping any query and anchor (review cards and alerts link with both).
function Moved({ to }) {
  const { search, hash } = useLocation()
  const params = useParams()
  return <Navigate to={{ pathname: generatePath(to, params), search, hash }} replace />
}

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
          {/* The nine destinations */}
          <Route path="/"                element={<Today />} />
          <Route path="/review"          element={<Review />} />
          <Route path="/location/:tab?"  element={<LocationHub />} />
          <Route path="/finance/:tab?"   element={<Finance />} />
          <Route path="/health/:tab?"    element={<Health />} />
          <Route path="/journal/:tab?"   element={<Journal />} />
          <Route path="/insights/:tab?"  element={<Insights />} />
          <Route path="/trevor"          element={<Trevor />} />
          <Route path="/system"                 element={<System />} />
          <Route path="/system/status"          element={<Status />} />
          <Route path="/system/watchdog"        element={<Watchdog />} />
          <Route path="/system/data"            element={<DataHealth />} />
          <Route path="/system/automation/:tab?" element={<Automation />} />
          <Route path="/system/backups"         element={<Backups />} />
          <Route path="/system/db"              element={<Database />} />
          <Route path="/system/db/table/:table" element={<DatabaseTable />} />
          <Route path="/system/config"          element={<Config />} />
          <Route path="/system/codex"           element={<Codex />} />
          {/* Old addresses */}
          <Route path="/location/live"   element={<Moved to="/location/now" />} />
          <Route path="/location/quality" element={<Navigate to="/system/data?area=location&open=gps" replace />} />
          <Route path="/health/gaps"     element={<Navigate to="/system/data?area=health&open=gaps" replace />} />
          <Route path="/health/sources"  element={<Navigate to="/system/data?area=health&open=health" replace />} />
          <Route path="/finance/sources" element={<Navigate to="/system/data?area=finance" replace />} />
          <Route path="/ml"              element={<Moved to="/insights" />} />
          <Route path="/system/schedule" element={<Moved to="/system/automation" />} />
          <Route path="/system/logs"     element={<Moved to="/system/automation/logs" />} />
          <Route path="/crons"           element={<Moved to="/system/automation" />} />
          <Route path="/logs"            element={<Moved to="/system/automation/logs" />} />
          <Route path="/backups"         element={<Moved to="/system/backups" />} />
          <Route path="/db"              element={<Moved to="/system/db" />} />
          <Route path="/db/table/:table" element={<Moved to="/system/db/table/:table" />} />
          <Route path="/config"          element={<Moved to="/system/config" />} />
          <Route path="/tools"           element={<Navigate to="/finance/spending?add=cost-of-living" replace />} />
          <Route path="/system/tools"    element={<Navigate to="/finance/spending?add=cost-of-living" replace />} />
          <Route path="/codex"           element={<Moved to="/system/codex" />} />
          <Route path="/places"          element={<Moved to="/location/places" />} />
          <Route path="/categories"      element={<Moved to="/finance/categories" />} />
        </Route>
      </Routes>
      </Gate>
    </BrowserRouter>
    </TimeProvider>
    </BackendProvider>
  )
}
