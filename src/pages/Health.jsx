import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import BodyPage from './health/BodyPage'
import OldReview from './health/OldReview'
import TodayPage from './health/TodayPage'
import TrendsPage from './health/TrendsPage'

const PAGES = { today: TodayPage, trends: TrendsPage, body: BodyPage }

/**
 * Health: how am I doing (Today, Trends, Workouts and mood). Whether the data behind it is arriving is in System,
 * Data health. Review moved into the Review inbox; the old tab stays behind ?old=1 for now.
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
