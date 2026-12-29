import { useCallback, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { apiJson } from '../api'
import { Card } from '../components/Card'
import { HubHeader, ReadinessStrip } from '../components/hub/HubShell'
import ReviewQueue from '../components/hub/ReviewQueue'
import { useToast } from '../components/Toast'
import { usePolling } from '../hooks/usePolling'
import { stripCards } from '../v1Cards'
import { locationTabs } from './location/LocationScreen'
import NowPage from './location/NowPage'
import PatternsPage from './location/PatternsPage'
import PlacesPage from './location/PlacesPage'
import QualityTab from './location/QualityTab'
import TripsPage from './location/TripsPage'

const TAB_KEYS = ['now', 'places', 'trips', 'patterns', 'quality', 'review']

/**
 * Location: where you are (Now), the places you have been (Places), how the trip has unfolded (Trips), what is
 * unusual or typical (Patterns), and the two sections still to be moved: gaps and noise (Data quality) and things to
 * check (Review).
 */
export default function LocationHub() {
  const { tab } = useParams()
  const [search] = useSearchParams()
  if (!TAB_KEYS.includes(tab)) return <Navigate to="/location/now" replace />
  if (tab === 'review' && search.get('old') !== '1') return <Navigate to="/review?area=location" replace />
  if (tab === 'now') return <NowPage />
  if (tab === 'places') return <PlacesPage />
  if (tab === 'trips') return <TripsPage />
  if (tab === 'patterns') return <PatternsPage />
  return <OldSections tab={tab} />
}

/** Data quality and Review, under the status cards, until they move. */
function OldSections({ tab }) {
  const summary = usePolling('/api/hub/location', 30000)
  const status = usePolling('/api/v1/location/cards', 30000)
  const [scanning, setScanning] = useState(false)
  const { showToast, Toast } = useToast()
  const reloadHub = summary.reload
  const reloadCards = status.reload
  const reloadSummary = useCallback(() => { reloadHub(); reloadCards() }, [reloadHub, reloadCards])

  const scan = useCallback(async () => {
    setScanning(true)
    try {
      const r = await apiJson('/api/location/scan', { method: 'POST' })
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      const n = (r.unnamed_places?.raised || 0) + (r.jumps?.raised || 0)
      showToast(n ? `Scan done: ${n} new item${n === 1 ? '' : 's'} to review` : 'Scan done: nothing new', 'var(--green)')
      reloadSummary()
    } catch (e) {
      showToast(`Scan failed: ${e.message}`, 'var(--red)')
    } finally {
      setScanning(false)
    }
  }, [reloadSummary, showToast])

  const s = summary.data
  const cards = stripCards(status.data)

  const tabs = locationTabs(s?.queue?.total).map((t) => ({ ...t, key: t.label === 'Review' ? 'review' : t.to.split('/').pop() }))

  return (
    <div>
      <HubHeader title="Location" base="/location" tabs={tabs}
                 blurb="Where you are, the places you have been, and whether the data behind them is arriving and clean." />
      {summary.error && !s && <Card><span style={{ color: 'var(--red)' }}>Could not load the Location summary: {summary.error}</span></Card>}
      {s && <ReadinessStrip cards={cards} />}

      {tab === 'quality' && <QualityTab />}
      {tab === 'review' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={scan} disabled={scanning}>{scanning ? 'Scanning…' : '🔎 Scan now'}</button>
            <span className="dim" style={{ fontSize: 12 }}>
              Looks for visited places with no name and GPS jumps in the last 3 days. It also runs after every noise check. Spot and place suggestions take a couple of minutes to appear.
            </span>
          </div>
          <ReviewQueue domain="location" onChange={reloadSummary}
                       actions={(item) => item.kind === 'unnamed_place' && item.payload ? (
                         <Link className="btn btn-ghost btn-sm" to={`/location/places?place=${item.payload.known_place_id}`}>Name it…</Link>
                       ) : item.kind === 'suspicious_jump' && item.payload ? (
                         <Link className="btn btn-ghost btn-sm" to={`/location/now?date=${String(item.payload.timestamp).slice(0, 10)}`}>View on map</Link>
                       ) : null} />
        </>
      )}
      <Toast />
    </div>
  )
}
