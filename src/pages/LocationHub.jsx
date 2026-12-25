import { useCallback, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { apiJson } from '../api'
import { Card } from '../components/Card'
import { HubHeader, ReadinessStrip } from '../components/hub/HubShell'
import ReviewQueue from '../components/hub/ReviewQueue'
import { StatTile } from '../components/StatTile'
import { useToast } from '../components/Toast'
import { usePolling } from '../hooks/usePolling'
import { geocodeCard, lastFixCard, pointsCard, queueCard, unnamedPlacesCard, whereCard } from '../hubStatus'
import Location from './Location'
import Places from './Places'
import PatternsTab from './location/PatternsTab'
import QualityTab from './location/QualityTab'
import TripsTab from './location/TripsTab'

const TAB_KEYS = ['live', 'places', 'trips', 'patterns', 'quality', 'review']

/** Live tab header: the distances and place counts, above the map. */
function LiveStats({ s }) {
  if (!s) return null
  const { distance_km: d, country, places } = s
  return (
    <div className="grid grid-4" style={{ marginBottom: 16 }}>
      <StatTile label="Distance today" value={`${d.today} km`} sub={`${d.week} km in ${d.days} days`} />
      <StatTile label="Days in country" value={country ? String(country.days + 1) : '—'} sub={country ? country.country : ''} />
      <StatTile label="Places, 30 days" value={String(places.visited_30d)} sub={`${places.known} known in total`} />
      <StatTile label="Right now" value={places.current ? (places.current.label || 'Unnamed place') : 'Between places'}
                sub={places.current ? `since ${String(places.current.arrived_at).slice(11, 16)} UTC` : ''} valueStyle={{ fontSize: 17 }} />
    </div>
  )
}

/**
 * Location hub: is the phone reporting and is the data clean (status cards), the live map (Live), places and their
 * sub-places (Places), countries, flights and timezones (Trips), what the models see (Patterns), gaps and noise (Data quality) and things to check
 * (Review).
 */
export default function LocationHub() {
  const { tab } = useParams()
  const summary = usePolling('/api/hub/location', 30000)
  const [scanning, setScanning] = useState(false)
  const { showToast, Toast } = useToast()
  const reloadSummary = summary.reload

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

  if (!TAB_KEYS.includes(tab)) return <Navigate to="/location/live" replace />

  const s = summary.data
  const cards = s ? [
    { key: 'fix', label: 'Last fix', ...lastFixCard(s.latest), to: '/location/live' },
    { key: 'points', label: 'Fixes today', ...pointsCard(s.points_today, s.source_mix_7d), to: '/location/quality' },
    { key: 'where', label: 'Where', ...whereCard(s.country, s.timezone, s.places), to: '/location/trips' },
    { key: 'geo', label: 'Address lookups', ...geocodeCard(s.geocode_backlog), to: '/location/quality' },
    { key: 'unnamed', label: 'Places', ...unnamedPlacesCard(s.places), to: '/location/quality' },
    { key: 'queue', label: 'Review queue', ...queueCard(s.queue), to: '/location/review' },
  ] : []

  const tabs = [
    { key: 'live', label: 'Live' },
    { key: 'places', label: 'Places' },
    { key: 'trips', label: 'Trips' },
    { key: 'patterns', label: 'Patterns' },
    { key: 'quality', label: 'Data quality' },
    { key: 'review', label: 'Review', badge: s?.queue?.total },
  ]

  return (
    <div>
      <HubHeader title="Location" base="/location" tabs={tabs}
                 blurb="Where you are, the places you have been, and whether the data behind them is arriving and clean." />
      {summary.error && !s && <Card><span style={{ color: 'var(--red)' }}>Could not load the Location summary: {summary.error}</span></Card>}
      {s && <ReadinessStrip cards={cards} />}

      {tab === 'live' && (<><LiveStats s={s} /><Location embedded /></>)}
      {tab === 'places' && <Places embedded />}
      {tab === 'trips' && <TripsTab />}
      {tab === 'patterns' && <PatternsTab />}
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
                         <Link className="btn btn-ghost btn-sm" to={`/location/live?date=${String(item.payload.timestamp).slice(0, 10)}`}>View on map</Link>
                       ) : null} />
        </>
      )}
      <Toast />
    </div>
  )
}
