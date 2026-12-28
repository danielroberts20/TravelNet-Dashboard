import { useState, useEffect, useMemo, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiJson } from '../api'
import { timeSince } from '../utils'
import { buildPlacePopup, fmtDuration } from './placePopup'
import { useTime } from '../contexts/TimeContext'
import { Time } from '../components/Time'
import { useToast } from '../components/Toast'
import TravelMap from '../components/map/TravelMap'
import { AddHereModal } from '../components/map/AddHereModal'
import { placesContaining } from '../components/map/geo'

const MAP_TOGGLES = ['places', 'stays']
const loadCoverage = (query) => apiJson(`/api/location/coverage?${query}`)
const WINDOW_OPTIONS = [
  { label: '6h',  value: 6   },
  { label: '24h', value: 24  },
  { label: '48h', value: 48  },
  { label: '7d',  value: 168 },
]

const chip = (on) => ({
  minHeight: 44, padding: '0 12px', borderRadius: 5, fontSize: 12, cursor: 'pointer', fontFamily: 'var(--mono)',
  background: on ? 'var(--accent-lo)' : 'var(--surface)', color: on ? 'var(--accent)' : 'var(--text-dim)',
  border: `1px solid ${on ? 'var(--accent)' : 'var(--border2)'}`,
})

/** The live map. `embedded` hides the page title (the Location hub supplies its own) and fits the map under the hub's cards. */
export default function Location({ embedded = false }) {
  const [params] = useSearchParams()
  const { fmt, range } = useTime()
  const { Toast, showToast } = useToast()
  const today = new Date().toISOString().split('T')[0]

  const wantedDate = params.get('date')
  const [selectedDate, setSelectedDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(wantedDate || '') ? wantedDate : today)
  const [windowHours,  setWindowHours]  = useState(24)
  const [pointsData,   setPointsData]   = useState(null)
  const [places,       setPlaces]       = useState([])
  const [showPlaces,   setShowPlaces]   = useState(true)
  const [fetching,     setFetching]     = useState(false)
  const [error,        setError]        = useState(null)
  const [addTarget,    setAddTarget]    = useState(null)
  const [allGps,       setAllGps]       = useState(false)
  const [rawPoints,    setRawPoints]    = useState([])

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
    <>
      <div className="page-header" style={{ paddingBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
          {embedded ? <span /> : <h1>Location</h1>}
          {latest && (
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-dim)' }}>
              <Time value={latest.timestamp} /> · {timeSince(latest.timestamp)}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <input
            type="date" value={selectedDate} onChange={e => setSelectedDate(e.target.value)}
            style={{
              background: 'var(--surface)', border: '1px solid var(--border2)', color: 'var(--text-hi)',
              borderRadius: '5px', padding: '6px 10px', fontFamily: 'var(--mono)', fontSize: '12px',
              outline: 'none', cursor: 'pointer', minHeight: '44px',
            }}
          />
          <button className="btn btn-ghost" onClick={() => setSelectedDate(today)} style={{ minHeight: '44px' }}>Today</button>
          <div style={{ display: 'flex', gap: '3px' }}>
            {WINDOW_OPTIONS.map(opt => (
              <button key={opt.value} className={'level-btn' + (windowHours === opt.value ? ' active' : '')}
                      onClick={() => setWindowHours(opt.value)} style={{ minHeight: '44px' }}>
                {opt.label}
              </button>
            ))}
          </div>
          <button style={chip(showPlaces)} onClick={() => setShowPlaces(v => !v)}
                  title="Show every known place's radius, not just the ones visited in this window">
            All places
          </button>
          <button className="btn btn-ghost" onClick={() => { loadPoints(); loadPlaces() }} style={{ minHeight: '44px' }} title="Refresh">↺</button>
        </div>

        <div style={{
          marginTop: '8px', fontFamily: 'var(--mono)', fontSize: '11px',
          color: error ? 'var(--red)' : 'var(--text-dim)', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
        }}>
          {fetching
            ? 'Loading…'
            : error
              ? `Error: ${error}`
              : pointsData
                ? `${pointsData.simplified_count} pts${stayStats} · ${windowHours}h window · ${range(pointsData.window_start, pointsData.window_end)}`
                : '—'}
        </div>
      </div>

      <TravelMap
        rawPoints={rawPoints} onAllGps={setAllGps} loadCoverage={loadCoverage}
        segments={segments} stays={stays} places={mapPlaces} latest={latest} scrubber
        placePopup={placePopup} contextMenu={contextMenu}
        fitTo={fitTo} fitKey={pointsData} maxFitZoom={16}
        height={embedded ? 'max(420px, calc(100dvh - 520px))' : 'calc(100dvh - 250px)'} toggles={MAP_TOGGLES}
      >
        <div style={{ position: 'absolute', left: 8, top: 8, zIndex: 2, display: 'flex', gap: 10, fontSize: 10,
          background: 'rgba(13,15,20,.8)', color: '#e8edf8', padding: '4px 8px', borderRadius: 4, fontFamily: 'var(--mono)' }}>
          <span><span style={{ color: '#3d8ef0' }}>━</span> moving</span>
          <span><span style={{ color: '#f0b83d' }}>●</span> stay</span>
          <span><span style={{ color: '#34c47c' }}>○</span> place radius</span>
          <span style={{ color: '#5a6480' }}>right-click / long-press to add</span>
        </div>
      </TravelMap>

      <AddHereModal target={addTarget} onClose={() => setAddTarget(null)} onDone={loadPlaces} showToast={showToast} />
      <Toast />
    </>
  )
}
