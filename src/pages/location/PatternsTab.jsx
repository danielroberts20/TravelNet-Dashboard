import DestinationsCard from '../../components/location/ml/DestinationsCard'
import EmbeddingsCard from '../../components/location/ml/EmbeddingsCard'
import LearnedPhasesCard from '../../components/location/ml/LearnedPhasesCard'
import NoveltyCard from '../../components/location/ml/NoveltyCard'
import PhasesCard from '../../components/location/ml/PhasesCard'
import PlaceTypesCard from '../../components/location/ml/PlaceTypesCard'
import RoutineCard from '../../components/location/ml/RoutineCard'
import SettlingCard from '../../components/location/ml/SettlingCard'
import TransportCard from '../../components/location/ml/TransportCard'

/** One card per location model, newest work at the bottom. */
export default function PatternsTab() {
  return (
    <>
      <NoveltyCard />
      <PhasesCard />
      <LearnedPhasesCard />
      <RoutineCard />
      <PlaceTypesCard />
      <TransportCard />
      <SettlingCard />
      <DestinationsCard />
      <EmbeddingsCard />
    </>
  )
}
