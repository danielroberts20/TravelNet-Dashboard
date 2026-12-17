import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { DEMO } from './demo'
import DemoGate from './components/DemoGate'
import { BackendProvider } from './contexts/BackendContext'
import { TimeProvider } from './contexts/TimeContext'
import { Layout }       from './components/Layout'
import Login            from './pages/Login'
import Overview         from './pages/Overview'
import Database         from './pages/Database'
import DatabaseTable    from './pages/DatabaseTable'
import Schedule         from './pages/Schedule'
import Logs             from './pages/Logs'
import Backups          from './pages/Backups'
import LocationHub      from './pages/LocationHub'
import Health           from './pages/Health'
import Tools            from './pages/Tools'
import Config           from './pages/Config'
import Trevor           from './pages/Trevor'
import Codex           from './pages/Codex'
import ML              from './pages/ML'
import Journal         from './pages/Journal'
import Finance         from './pages/Finance'

// The real build renders the routes directly; the demo build puts its start screen and session banner around them.
const Gate = ({ children }) => (DEMO ? <DemoGate>{children}</DemoGate> : children)

export default function App() {
  return (
    <BackendProvider>
    <TimeProvider>
    <BrowserRouter>
      <Gate>
      <Routes>
        <Route path="/login" element={DEMO ? <Navigate to="/" replace /> : <Login />} />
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
