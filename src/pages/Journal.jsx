import { Navigate, useLocation, useParams } from 'react-router-dom'
import DaysPage from './journal/DaysPage'
import EntriesPage from './journal/EntriesPage'

const PAGES = { 'days': DaysPage, 'entries': EntriesPage }

/** Journal: what happened. Days to write about, with what was recorded to jog the memory, and every entry. */
export default function Journal() {
  const { tab } = useParams()
  const { search, hash } = useLocation()
  const Page = PAGES[tab]
  if (!Page) return <Navigate to={{ pathname: '/journal/days', search, hash }} replace />
  return <Page />
}
