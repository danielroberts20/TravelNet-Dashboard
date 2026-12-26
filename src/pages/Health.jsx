import { useCallback, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { apiJson } from '../api'
import { Card } from '../components/Card'
import { HubHeader, ReadinessStrip } from '../components/hub/HubShell'
import ReviewQueue from '../components/hub/ReviewQueue'
import { useToast } from '../components/Toast'
import { usePolling } from '../hooks/usePolling'
import { gapsCard, healthSyncCard, moodCard, queueCard, sleepCard, workoutsCard } from '../hubStatus'
import BodyTab from './health/BodyTab'
import GapsTab from './health/GapsTab'
import SourcesTab from './health/SourcesTab'
import TodayTab from './health/TodayTab'
import TrendsTab from './health/TrendsTab'

const TAB_KEYS = ['today', 'gaps', 'trends', 'body', 'sources', 'review']

/**
 * Health hub: is the watch syncing, how did you sleep, are there holes in the data (status cards), then Today, Coverage
 * and gaps, Sleep and activity (trends), Workouts and mood, Sources and the review queue.
 */
export default function Health() {
  const { tab } = useParams()
  const summary = usePolling('/api/hub/health', 30000)
  const [scanning, setScanning] = useState(false)
  const { showToast, Toast } = useToast()
  const reloadSummary = summary.reload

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

  if (!TAB_KEYS.includes(tab)) return <Navigate to="/health/today" replace />

  const s = summary.data
  const cards = s ? [
    { key: 'sync', label: 'Last data', ...healthSyncCard(s.latest), to: '/health/sources' },
    { key: 'sleep', label: 'Sleep last night', ...sleepCard(s.today.sleep), to: '/health/trends' },
    { key: 'gaps', label: 'Data gaps', ...gapsCard(s.gaps), to: '/health/gaps' },
    { key: 'workouts', label: 'Workouts', ...workoutsCard(s.workouts), to: '/health/body' },
    { key: 'mood', label: 'Mood', ...moodCard(s.mood), to: '/health/body' },
    { key: 'queue', label: 'Review queue', ...queueCard(s.queue), to: '/health/review' },
  ] : []

  const tabs = [
    { key: 'today', label: 'Today' },
    { key: 'gaps', label: 'Coverage and gaps', badge: (s?.gaps?.open || 0) + (s?.gaps?.confirmed || 0) },
    { key: 'trends', label: 'Sleep and activity' },
    { key: 'body', label: 'Workouts and mood' },
    { key: 'sources', label: 'Sources' },
    { key: 'review', label: 'Review', badge: s?.queue?.total },
  ]

  return (
    <div>
      <HubHeader title="Health" base="/health" tabs={tabs}
                 blurb="Sleep, heart rate, activity, workouts and mood, and whether the data behind them is arriving." />
      {summary.error && !s && <Card><span style={{ color: 'var(--red)' }}>Could not load the Health summary: {summary.error}</span></Card>}
      {s && <ReadinessStrip cards={cards} />}

      {tab === 'today' && <TodayTab summary={s} />}
      {tab === 'gaps' && <GapsTab onChange={reloadSummary} showToast={showToast} />}
      {tab === 'trends' && <TrendsTab />}
      {tab === 'body' && <BodyTab />}
      {tab === 'sources' && <SourcesTab />}
      {tab === 'review' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={scan} disabled={scanning}>{scanning ? 'Scanning…' : '🔎 Scan now'}</button>
            <span className="dim" style={{ fontSize: 12 }}>
              Looks for implausible heart rates in the last 7 days and overlapping sleep records in the last 14. It also runs after every daily health check.
            </span>
          </div>
          <ReviewQueue domain="health" onChange={reloadSummary} />
        </>
      )}
      <Toast />
    </div>
  )
}
