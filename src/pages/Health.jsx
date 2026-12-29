import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import BodyPage from './health/BodyPage'
import GapsPage from './health/GapsPage'
import OldReview from './health/OldReview'
import SourcesPage from './health/SourcesPage'
import TodayPage from './health/TodayPage'
import TrendsPage from './health/TrendsPage'

const PAGES = { today: TodayPage, trends: TrendsPage, body: BodyPage, gaps: GapsPage, sources: SourcesPage }

/**
 * Health: how am I doing (Today, Trends, Workouts and mood), and whether the data behind it is arriving (Coverage and
 * gaps, Sources). Review moved into the Review inbox; the old tab stays behind ?old=1 for now.
 */
export default function Health() {
  const { tab } = useParams()
  const [query] = useSearchParams()
  const { search, hash } = useLocation()
  if (tab === 'review') return query.get('old') === '1' ? <OldReview /> : <Navigate to="/review?area=health" replace />
  const Page = PAGES[tab]
  if (!Page) return <Navigate to={{ pathname: '/health/today', search, hash }} replace />
  return <Page key={tab} />
}
