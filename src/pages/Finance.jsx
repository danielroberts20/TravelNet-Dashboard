import { useCallback, useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { apiJson } from '../api'
import { Card } from '../components/Card'
import { HubHeader, ReadinessStrip } from '../components/hub/HubShell'
import ReviewQueue from '../components/hub/ReviewQueue'
import { useToast } from '../components/Toast'
import { usePolling } from '../hooks/usePolling'
import {
  backupsCard, bankApiCard, categoriserCard, fxCard, queueCard, uploadsCard,
} from '../hubStatus'
import CategoryReview from './CategoryReview'
import CategoriserReport from '../components/CategoriserReport'
import NameModal from './finance/NameModal'
import NamesTab from './finance/NamesTab'
import OverviewTab from './finance/OverviewTab'
import SourcesTab from './finance/SourcesTab'
import TransactionsTab from './finance/TransactionsTab'

const TAB_KEYS = ['overview', 'transactions', 'review', 'categories', 'names', 'sources']

/**
 * Finance hub: is the money data arriving and fresh (status cards), what was spent (Overview), every transaction with
 * its friendly name and place (Transactions), things to check (Review), the category check (Categories), name rules
 * (Names and places) and where the data comes from (Sources).
 */
export default function Finance() {
  const { tab } = useParams()
  const summary = usePolling('/api/hub/finance', 30000)
  const [backups, setBackups] = useState(null)
  const [places, setPlaces] = useState([])
  const [naming, setNaming] = useState(null)          // the transaction being named, or null
  const [refreshKey, setRefreshKey] = useState(0)     // bumped after a save so lists reload
  const { showToast, Toast } = useToast()

  useEffect(() => {
    const load = () => apiJson('/api/backups').then((b) => { if (!b.error) setBackups(b) }).catch(() => {})
    load()
    const id = setInterval(() => { if (!document.hidden) load() }, 300000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    apiJson('/api/finance/places').then((d) => setPlaces(d.places || [])).catch(() => {})
  }, [])

  const reloadSummary = summary.reload
  const changed = useCallback(() => {
    setRefreshKey((k) => k + 1)
    reloadSummary()
  }, [reloadSummary])

  const [sampling, setSampling] = useState(false)
  const [sampleKey, setSampleKey] = useState(0)        // remounts the review list after a sample is pulled
  const pullSample = useCallback(async () => {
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
  }, [showToast, changed])

  if (!TAB_KEYS.includes(tab)) return <Navigate to="/finance/overview" replace />

  const s = summary.data
  const cards = s ? [
    { key: 'bank', label: 'Bank API', ...bankApiCard(s.accounts), to: '/finance/sources' },
    { key: 'uploads', label: 'Manual uploads', ...uploadsCard(s.sources, backups), to: '/finance/sources' },
    { key: 'backups', label: 'Backups', ...backupsCard(backups), to: '/backups' },
    { key: 'fx', label: 'FX rates', ...fxCard(s.fx_latest, backups) },
    { key: 'cat', label: 'Categoriser', ...categoriserCard(s.categoriser), to: '/finance/categories' },
    { key: 'queue', label: 'Review queue', ...queueCard(s.queue), to: '/finance/review' },
  ] : []

  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'transactions', label: 'Transactions' },
    { key: 'review', label: 'Review', badge: s?.queue?.total },
    { key: 'categories', label: 'Categories' },
    { key: 'names', label: 'Names and places' },
    { key: 'sources', label: 'Sources' },
  ]

  return (
    <div>
      <HubHeader title="Finance" base="/finance" tabs={tabs}
                 blurb="Transactions, names and places, categories and the health of the feeds behind them." />
      {summary.error && !s && <Card><span style={{ color: 'var(--red)' }}>Could not load the Finance summary: {summary.error}</span></Card>}
      {s && <ReadinessStrip cards={cards} />}

      {tab === 'overview' && <OverviewTab summary={s} />}
      {tab === 'transactions' && <TransactionsTab summary={s} onName={setNaming} refreshKey={refreshKey} showToast={showToast} onChange={changed} />}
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
          <CategoriserReport />
        </>
      )}
      {tab === 'names' && <NamesTab onName={setNaming} refreshKey={refreshKey} showToast={showToast} onChange={changed} />}
      {tab === 'sources' && <SourcesTab summary={s} backups={backups} />}

      {naming && (
        <NameModal tx={naming} places={places} showToast={showToast}
                   onClose={() => setNaming(null)}
                   onSaved={() => { setNaming(null); changed() }} />
      )}
      <Toast />
    </div>
  )
}
