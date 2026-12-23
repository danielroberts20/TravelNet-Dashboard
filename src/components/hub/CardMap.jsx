// The small map on a review card about a spot or a place: current circles, the one being proposed (dashed) and
// the GPS points behind the suggestion. Mounted only when opened, so a long queue does not hold dozens of maps.
import TravelMap from '../map/TravelMap'
import { mapView } from '../../reviewCard'

export default function CardMap({ id, map }) {
  const view = mapView(map)
  return (
    <div style={{ marginTop: 8 }}>
      <TravelMap subPlaces={view.subPlaces} preview={view.preview} points={view.points} fitTo={view.fitTo}
                 fitKey={`card:${id}`} height="clamp(200px, 34vh, 300px)" maxFitZoom={18} />
    </div>
  )
}
