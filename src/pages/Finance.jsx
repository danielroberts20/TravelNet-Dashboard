import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import MerchantsPage from './finance/MerchantsPage'
import OldTabs from './finance/OldTabs'
import SourcesPage from './finance/SourcesPage'
import SpendingPage from './finance/SpendingPage'
import TransactionsPage from './finance/TransactionsPage'

const PAGES = { spending: SpendingPage, transactions: TransactionsPage, merchants: MerchantsPage, sources: SourcesPage }
// The old addresses of two sections.
const RENAMED = Object.fromEntries([['overview', 'spending'], ['names', 'merchants']])
// Review and the category check moved into the Review inbox. The old tabs stay behind ?old=1 for now.
const IN_REVIEW = { review: '/review?area=finance', categories: '/review?area=finance&kind=category_check' }

/**
 * Finance: where the money is going (Spending), every transaction (Transactions), the names given to merchants
 * (Merchants) and where the data comes from (Sources).
 */
export default function Finance() {
  const { tab } = useParams()
  const [query] = useSearchParams()
  const { search, hash } = useLocation()
  if (IN_REVIEW[tab]) return query.get('old') === '1' ? <OldTabs tab={tab} /> : <Navigate to={IN_REVIEW[tab]} replace />
  const Page = PAGES[tab]
  if (!Page) return <Navigate to={{ pathname: `/finance/${RENAMED[tab] || 'spending'}`, search, hash }} replace />
  return <Page />
}
