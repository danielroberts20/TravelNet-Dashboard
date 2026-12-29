import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../api'
import { HubHeader, ReadinessStrip } from '../../components/hub/HubShell'
import ReviewQueue from '../../components/hub/ReviewQueue'
import { useToast } from '../../components/Toast'
import { usePolling } from '../../hooks/usePolling'
import { stripCards } from '../../v1Cards'
import CategoryReview from '../CategoryReview'
import { usePlaces } from './FinanceScreen'
import NameSheet from './NameSheet'

const TABS = [
  { key: 'spending', label: 'Spending' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'merchants', label: 'Merchants' },
  { key: 'sources', label: 'Sources' },
  { key: 'review', label: 'Review', to: '/review?area=finance' },
]

/** The Review and Categories tabs as they were, behind ?old=1 until the Review inbox has proved itself. */
export default function OldTabs({ tab }) {
  const summary = usePolling('/api/hub/finance', 30000)
  const status = usePolling('/api/v1/finance/cards', 30000)
  const places = usePlaces()
  const [naming, setNaming] = useState(null)
  const [sampling, setSampling] = useState(false)
  const [sampleKey, setSampleKey] = useState(0)        // remounts the review list after a sample is pulled
  const { showToast, Toast } = useToast()

  const reloadHub = summary.reload
  const reloadCards = status.reload
  const changed = useCallback(() => { reloadHub(); reloadCards() }, [reloadHub, reloadCards])

  const pullSample = async () => {
    setSampling(true)
    try {
      const r = await apiJson('/api/finance/category-sample', { method: 'POST' })
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      showToast(r.raised ? `Added ${r.raised} transaction${r.raised === 1 ? '' : 's'} to check` : `Nothing to add: ${r.open} already waiting`, 'var(--green)')
      setSampleKey((k) => k + 1)
      changed()
    } catch (e) {
      showToast(`Could not pull a sample: ${e.message}`, 'var(--red)')
    } finally {
      setSampling(false)
    }
  }

  const s = summary.data

  return (
    <div>
      <HubHeader title="Finance" base="/finance" tabs={TABS.map((t) => ({ ...t, badge: t.key === 'review' ? s?.queue?.total : 0 }))} />
      {s && <ReadinessStrip cards={stripCards(status.data)} />}
      {tab === 'review' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <button className="btn btn-ghost" onClick={pullSample} disabled={sampling}>{sampling ? 'Pulling…' : '🎲 Pull a category sample'}</button>
            <span className="dim" style={{ fontSize: 12 }}>
              Adds up to 10 automatically categorised transactions to check, the unsure ones more often. Confirm or correct each one here.
            </span>
          </div>
          <ReviewQueue key={sampleKey} domain="finance" onChange={changed}
                       actions={(item) => item.kind === 'unique_amount' && item.payload ? (
                         <button className="btn btn-ghost btn-sm" onClick={() => setNaming({
                           id: item.payload.id, source: item.payload.source, currency: item.payload.currency,
                           amount: item.payload.amount, merchant: item.payload.merchant, timestamp: item.payload.timestamp,
                         })}>Name it…</button>
                       ) : null} />
        </>
      )}
      {tab === 'categories' && (
        <>
          <CategoryReview embedded />
          <p style={{ marginTop: 24 }}>
            <Link to="/insights/models?model=categoriser" style={{ color: 'var(--accent)' }}>
              Categoriser accuracy is under Insights, Models →
            </Link>
          </p>
        </>
      )}
      {naming && (
        // The sheet takes its colours from .tn-ui, which this old page does not have around it.
        <div className="tn-ui" style={{ display: 'contents' }}>
          <NameSheet tx={naming} places={places} onClose={() => setNaming(null)}
                     onSaved={(message) => { setNaming(null); showToast(message, 'var(--green)'); changed() }} />
        </div>
      )}
      <Toast />
    </div>
  )
}
