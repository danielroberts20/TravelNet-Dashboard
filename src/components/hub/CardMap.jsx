// The small map on a review card: a spot or a place (current circles, the one being proposed dashed, the GPS points
// behind the suggestion) or a journey's route. Mounted only when opened, and an ``open`` map only while it is near
// the screen, so a long queue does not hold dozens of maps (browsers allow only a handful at once).
import { useEffect, useRef, useState } from 'react'
import TravelMap from '../map/TravelMap'
import { mapView } from '../../reviewCard'

export default function CardMap({ id, map }) {
  const view = mapView(map)
  // The map credit sits over the bottom of a small map: leave room under a route so its start stays in sight.
  const lats = view.segments.length ? view.fitTo.map((p) => p[1]) : []
  const fitTo = lats.length
    ? view.fitTo.concat([[view.fitTo[0][0], Math.min(...lats) - 0.3 * (Math.max(...lats) - Math.min(...lats))]])
    : view.fitTo
  return (
    <div style={{ marginTop: 8 }}>
      <TravelMap subPlaces={view.subPlaces} preview={view.preview} points={view.points} fitTo={fitTo}
                 segments={view.segments} smooth={false} fitKey={`card:${id}`} height="clamp(200px, 34vh, 300px)" maxFitZoom={18} />
    </div>
  )
}

/** A map that shows without being asked for: it exists only while its card is near the screen. */
export function VisibleCardMap({ id, map }) {
  const ref = useRef(null)
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !ref.current) return undefined
    const seen = new IntersectionObserver((entries) => setNear(entries[entries.length - 1].isIntersecting), { rootMargin: '200px' })
    seen.observe(ref.current)
    return () => seen.disconnect()
  }, [])
  return (
    <div ref={ref} style={{ minHeight: 'clamp(200px, 34vh, 300px)', marginTop: 8 }}>
      {near && <CardMap id={id} map={map} />}
    </div>
  )
}
