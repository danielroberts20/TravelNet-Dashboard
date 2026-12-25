import NoveltyCard from '../../components/location/ml/NoveltyCard'
import PhasesCard from '../../components/location/ml/PhasesCard'

/** One card per location model, newest work at the bottom. */
export default function PatternsTab() {
  return (
    <>
      <NoveltyCard />
      <PhasesCard />
    </>
  )
}
