import { useMemo } from 'react'
import { useTime } from '../../contexts/TimeContext'
import TravelMap from '../../components/map/TravelMap'

/** Map of one day: the GPS track, known-place visits and geotagged photos. */
export function DayMap({ detail, timeZone }) {
  const { fmt } = useTime()
  const hasTrack = (detail?.track?.length ?? 0) > 1

  // The day track is coordinates only (no times), so it draws without the time-on-hover readout.
  const segments = useMemo(() => (hasTrack ? [detail.track.map(([longitude, latitude]) => ({ longitude, latitude }))] : []),
    [detail, hasTrack])

  const points = useMemo(() => {
    if (!detail) return []
    // One labelled dot per known place (a place visited twice in a day gets one dot with the total time).
    const seen = new Map()
    for (const v of detail.visits || []) {
      if (v.latitude == null) continue
      const key = `${v.latitude.toFixed(5)},${v.longitude.toFixed(5)}`
      const prev = seen.get(key)
      if (prev) { prev.minutes += v.duration_mins || 0; continue }
      seen.set(key, { v, minutes: v.duration_mins || 0 })
    }
    const places = [...seen.values()].map(({ v, minutes }) => {
      const name = v.label || v.locality || v.city || 'Unlabelled place'
      return { latitude: v.latitude, longitude: v.longitude, color: '#34c47c', name,
               label: `${name}${minutes ? ` · ${minutes} min` : ''}` }
    })
    // Photos: no permanent labels (there can be dozens); click one for when it was taken.
    const photos = (detail.photos || []).filter(p => p.latitude != null && p.longitude != null)
      .map(p => ({ latitude: p.latitude, longitude: p.longitude, label: `Photo · ${fmt(p.taken_at, { tz: timeZone, dateless: true })}` }))
    return [...photos, ...places]
  }, [detail, fmt, timeZone])

  const fitTo = useMemo(() => [...(detail?.track || []), ...points.map(p => [p.longitude, p.latitude])], [detail, points])

  if (!hasTrack) {
    return (
      <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-dim)', fontSize: 12 }}>
        No location data for this day
      </div>
    )
  }
  return (
    <TravelMap segments={segments} points={points} fitTo={fitTo} fitKey={detail} maxFitZoom={15} timeZone={timeZone}>
      <div style={{ position: 'absolute', left: 8, top: 8, zIndex: 2, display: 'flex', gap: 10, fontSize: 10,
        background: 'rgba(13,15,20,.8)', color: '#e8edf8', padding: '4px 8px', borderRadius: 4, fontFamily: 'var(--mono)' }}>
        <span><span style={{ color: '#3d8ef0' }}>━</span> route</span>
        <span><span style={{ color: '#34c47c' }}>●</span> known place</span>
        <span><span style={{ color: '#f0b83d' }}>●</span> photo</span>
      </div>
    </TravelMap>
  )
}
