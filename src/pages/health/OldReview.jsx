import { useCallback, useState } from 'react'
import { apiJson } from '../../api'
import { HubHeader, ReadinessStrip } from '../../components/hub/HubShell'
import ReviewQueue from '../../components/hub/ReviewQueue'
import { useToast } from '../../components/Toast'
import { usePolling } from '../../hooks/usePolling'
import { stripCards } from '../../v1Cards'

/** The old Health review tab, reachable at ?old=1 from the Review inbox until it is removed. */
export default function OldReview() {
  const summary = usePolling('/api/hub/health', 30000)
  const status = usePolling('/api/v1/health/cards', 30000)
  const [scanning, setScanning] = useState(false)
  const { showToast, Toast } = useToast()
  const reloadHub = summary.reload
  const reloadCards = status.reload
  const reloadSummary = useCallback(() => { reloadHub(); reloadCards() }, [reloadHub, reloadCards])
  const scan = useCallback(async () => {
    setScanning(true)
    try {
      const r = await apiJson('/api/health/scan', { method: 'POST' })
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      const n = (r.hr_spikes?.raised || 0) + (r.sleep_overlaps?.raised || 0) + (r.low_sleep?.raised || 0)
      showToast(n ? `Scan done: ${n} new item${n === 1 ? '' : 's'} to review` : 'Scan done: nothing new', 'var(--green)')
      reloadSummary()
    } catch (e) {
      showToast(`Scan failed: ${e.message}`, 'var(--red)')
    } finally {
      setScanning(false)
    }
  }, [reloadSummary, showToast])

  const s = summary.data
  const tabs = [
    { key: 'today', label: 'Today' },
    { key: 'gaps', label: 'Coverage and gaps', badge: (s?.gaps?.open || 0) + (s?.gaps?.confirmed || 0) },
    { key: 'trends', label: 'Trends' },
    { key: 'body', label: 'Workouts and mood' },
    { key: 'sources', label: 'Sources' },
    { key: 'review', label: 'Review', badge: s?.queue?.total, to: '/review?area=health' },
  ]

  return (
    <div>
      <HubHeader title="Health" base="/health" tabs={tabs} blurb="The old review tab." />
      {s && <ReadinessStrip cards={stripCards(status.data)} />}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" onClick={scan} disabled={scanning}>{scanning ? 'Scanning…' : '🔎 Scan now'}</button>
        <span className="dim" style={{ fontSize: 12 }}>
          Looks for implausible heart rates in the last 7 days and overlapping sleep records in the last 14. It also runs after every daily health check.
        </span>
      </div>
      <ReviewQueue domain="health" onChange={reloadSummary} />
      <Toast />
    </div>
  )
}
