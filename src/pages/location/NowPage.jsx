import { useState, useEffect, useMemo, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiJson } from '../../api'
import { buildPlacePopup, fmtDuration } from '../placePopup'
import { useTime } from '../../contexts/TimeContext'
import { Time } from '../../components/Time'
import { useToast } from '../../components/Toast'
import { usePolling } from '../../hooks/usePolling'
import TravelMap from '../../components/map/TravelMap'
import { AddHereModal } from '../../components/map/AddHereModal'
import { placesContaining } from '../../components/map/geo'
import { Button, Card, Field, Segmented, Stat, Switch } from '../../ui'
import { LocationScreen } from './LocationScreen'

const MAP_TOGGLES = ['places', 'stays']
const loadCoverage = (query) => apiJson(`/api/location/coverage?${query}`)
const WINDOWS = { '6h': 6, '24h': 24, '48h': 48, '7d': 168 }
const TILE_LOOK = { distance: ['route', 'teal'], country: ['calendar', 'indigo'], place: ['pin', 'blue'] }

/** Where you are and what you have done today: the live map first, then the day's figures (from the server). */
export default function NowPage() {
  const [params] = useSearchParams()
  const { fmt, range } = useTime()
  const { Toast, showToast } = useToast()
  const today = new Date().toISOString().split('T')[0]
  const now = usePolling('/api/v1/location/now', 30000)

  const wantedDate = params.get('date')
  const [selectedDate, setSelectedDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(wantedDate || '') ? wantedDate : today)
  const [windowName,   setWindowName]   = useState('24h')
  const [pointsData,   setPointsData]   = useState(null)
  const [places,       setPlaces]       = useState([])
  const [showPlaces,   setShowPlaces]   = useState(true)
  const [fetching,     setFetching]     = useState(false)
  const [error,        setError]        = useState(null)
  const [addTarget,    setAddTarget]    = useState(null)
  const [allGps,       setAllGps]       = useState(false)
  const [rawPoints,    setRawPoints]    = useState([])
  const windowHours = WINDOWS[windowName]

  const loadPoints = useCallback(async () => {
    setFetching(true)
    setError(null)
    try {
      const res = await apiJson(`/api/location-points?end_date=${selectedDate}&hours=${windowHours}`)
      if (res.error) throw new Error(res.error)
      setPointsData(res)
    } catch (e) {
      setError(e.message)
    } finally {
      setFetching(false)
    }
  }, [selectedDate, windowHours])

  // Every raw point is a big download, so it is only fetched while "All GPS points" is ticked. It reloads with
  // the track (pointsData), and a late answer for a day or window already left is dropped.
  useEffect(() => {
    if (!allGps) { setRawPoints([]); return undefined }
    let stale = false
    apiJson(`/api/location-points?end_date=${selectedDate}&hours=${windowHours}&raw=1`)
      .then(d => { if (!stale) setRawPoints(d.raw || []) })
      .catch(() => { if (!stale) setRawPoints([]) })
    return () => { stale = true }
  }, [allGps, pointsData]) // eslint-disable-line react-hooks/exhaustive-deps

  const loadPlaces = useCallback(() => {
    apiJson('/api/location/known-places').then(d => { if (!d.error) setPlaces(d.places || []) }).catch(() => {})
  }, [])

  useEffect(() => { loadPoints() }, [loadPoints])
  // Today's map keeps itself fresh; an older day does not change.
  useEffect(() => {
    if (selectedDate !== today) return undefined
    const id = setInterval(() => { if (!document.hidden) loadPoints() }, 60000)
    return () => clearInterval(id)
  }, [selectedDate, today, loadPoints])
  useEffect(() => { loadPlaces() }, [loadPlaces])

  const segments = pointsData?.segments || []
  const stays = pointsData?.stays || []
  const pts = segments[0] || []
  const latest = pts.length > 0 ? pts[pts.length - 1] : null

  const visitsByPlace = useMemo(() => {
    const out = {}
    for (const v of pointsData?.visits || []) (out[v.known_place_id] ||= []).push(v)
    return out
  }, [pointsData])

  // Places visited in the window are always labelled; the rest show their circles from zoom 13.
  const mapPlaces = useMemo(() => (showPlaces ? places : places.filter(p => visitsByPlace[p.id]))
    .map(p => {
      const vs = visitsByPlace[p.id]
      const base = p.label || ''
      const label = !vs ? base : vs.length === 1 ? `${base} · ${fmtDuration(vs[0].duration_mins)}` : `${base} ×${vs.length}`
      return { ...p, label, selected: !!vs }
    }), [places, showPlaces, visitsByPlace])

  const placePopup = useCallback((p) => {
    const original = places.find(x => x.id === p.id) || p
    return buildPlacePopup(original, visitsByPlace[p.id] || null, document, fmt)
  }, [places, visitsByPlace, fmt])

  const contextMenu = useCallback((ll) => {
    const parents = placesContaining(places, ll.lat, ll.lng)
    return [
      { label: 'Add place here', onSelect: () => setAddTarget({ kind: 'place', latitude: ll.lat, longitude: ll.lng }) },
      { label: parents.length ? `Add sub-place here (in ${parents[0].label || 'place'})` : 'Add sub-place here',
        disabled: !parents.length, hint: parents.length ? '' : 'Only inside a known place',
        onSelect: () => setAddTarget({ kind: 'sub', latitude: ll.lat, longitude: ll.lng, parents }) },
    ]
  }, [places])

  const fitTo = useMemo(() => {
    const c = segments.flat().map(p => [p.longitude, p.latitude])
    stays.forEach(s => c.push([s.longitude, s.latitude]))
    return c
  }, [segments, stays])

  const stayStats = stays.length ? ` · ${stays.length} stay${stays.length === 1 ? '' : 's'}` : ''

  return (
    <LocationScreen data={now.data} error={now.data ? null : now.error}>
      <section className="tn-card tn-card-flush" aria-label="Live map">
        <TravelMap
          rawPoints={rawPoints} onAllGps={setAllGps} loadCoverage={loadCoverage}
          segments={segments} stays={stays} places={mapPlaces} latest={latest} scrubber
          placePopup={placePopup} contextMenu={contextMenu}
          fitTo={fitTo} fitKey={pointsData} maxFitZoom={16}
          height="clamp(280px, 46dvh, 620px)" toggles={MAP_TOGGLES}
        />
        <div className="tn-pad">
          <div className="tn-legend">
            <span className="tn-tone-blue"><i />Moving</span>
            <span className="tn-tone-orange"><i />Stay</span>
            <span className="tn-tone-green"><i />Place</span>
          </div>
          <Segmented label="Time window" options={Object.keys(WINDOWS)} value={windowName} onChange={setWindowName} />
        </div>
      </section>

      <div className="tn-stats tn-stats-3">
        {(now.data?.tiles || []).map(t => {
          const [icon, tone] = TILE_LOOK[t.key] || ['pin', 'blue']
          return <Stat key={t.key} icon={icon} tone={tone} label={t.label} value={t.value}
                       note={t.since ? <>since <Time value={t.since} /></> : t.note} />
        })}
      </div>

      <Card>
        <div className="tn-toolbar" style={{ marginTop: 0 }}>
          <Field label="Window ends on" type="date" value={selectedDate} onChange={e => setSelectedDate(e.target.value)} />
          <Button kind="tinted" onClick={() => setSelectedDate(today)}>Today</Button>
          <Button kind="tinted" onClick={() => { loadPoints(); loadPlaces(); now.reload() }}>Refresh</Button>
        </div>
        <Switch label="Show all places" checked={showPlaces} onChange={setShowPlaces} />
        <p className="tn-foot" role="status">
          {fetching ? 'Loading…'
            : error ? <span className="tn-tone-red" style={{ color: 'var(--tone-text)' }}>Error: {error}</span>
              : !pointsData ? '—'
                : <>{pointsData.simplified_count} points{stayStats} · {range(pointsData.window_start, pointsData.window_end)}
                  {latest && <> · last point <Time value={latest.timestamp} /></>}</>}
        </p>
        <p className="tn-foot">To add a place, press and hold the map, or right-click it.</p>
      </Card>

      <AddHereModal target={addTarget} onClose={() => setAddTarget(null)} onDone={() => { loadPlaces(); now.reload() }} showToast={showToast} />
      <Toast />
    </LocationScreen>
  )
}
