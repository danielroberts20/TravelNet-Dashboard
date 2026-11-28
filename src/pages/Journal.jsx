import { useState } from 'react'
import { useToast } from '../components/Toast'
import { DaysTab } from './journal/DaysTab'
import { EntriesTab } from './journal/EntriesTab'

/**
 * Journal: fill in the days with no entry (cards with the day's data and a map),
 * and manage every entry. Entries are stored in TravelNet and indexed by Trevor.
 */
export default function Journal() {
  const [tab, setTab] = useState('days')
  const { showToast, Toast } = useToast()

  return (
    <div>
      <div className="page-header">
        <h1>Journal</h1>
        <p>Fill in days you didn't write about, using what TravelNet recorded to jog your memory.</p>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
        <button className={`btn ${tab === 'days' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('days')}>Days to fill in</button>
        <button className={`btn ${tab === 'entries' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('entries')}>All entries</button>
      </div>
      {tab === 'days' ? <DaysTab showToast={showToast} /> : <EntriesTab showToast={showToast} />}
      <Toast />
    </div>
  )
}
