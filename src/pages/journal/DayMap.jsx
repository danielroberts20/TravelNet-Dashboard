import { useMemo } from 'react'
import TravelMap from '../../components/map/TravelMap'
import { useTime } from '../../contexts/TimeContext'
import { Legend } from '../../ui'

/** Map of one day: the GPS track, known places visited and photos with a location. */
export default function DayMap({ detail }) {
  const { fmt } = useTime()
  const { track, places } = detail.map
  const hasTrack = track.length > 1

  // The day track is coordinates only (no times), so it draws without the time-on-hover readout.
  const segments = useMemo(() => (hasTrack ? [track.map(([longitude, latitude]) => ({ longitude, latitude }))] : []),
    [track, hasTrack])
  const points = useMemo(() => [
    // Photos: no permanent labels (there can be dozens); pick one for when it was taken.
    ...detail.photos.filter((p) => p.latitude != null && p.longitude != null)
      .map((p) => ({ latitude: p.latitude, longitude: p.longitude, label: `Photo · ${fmt(p.taken_at, { tz: detail.timezone, dateless: true })}` })),
    ...places.map((p) => ({ ...p, color: '#34c47c' })),
  ], [detail, places, fmt])
  const fitTo = useMemo(() => [...track, ...points.map((p) => [p.longitude, p.latitude])], [track, points])

  if (!hasTrack) return <p className="tn-foot">No location data for this day.</p>
  return (
    <div className="tn-editor">
      <TravelMap segments={segments} points={points} fitTo={fitTo} fitKey={detail} maxFitZoom={15} timeZone={detail.timezone} />
      <div className="tn-pad-x">
        <Legend items={[{ label: 'Route', tone: 'blue' }, { label: 'Known place', tone: 'green' }, { label: 'Photo', tone: 'orange' }]} />
      </div>
    </div>
  )
}
