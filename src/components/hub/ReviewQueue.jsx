import { useState } from 'react'
import { apiJson } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { Badge } from '../Badge'
import { Card } from '../Card'
import { useToast } from '../Toast'
import { agoLabel, money } from '../../hubStatus'

const post = (path, body) => apiJson(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
})

/** How each kind of item reads. Unknown kinds fall back to the title and the payload's simple fields. */
function Summary({ item }) {
  const p = item.payload || {}
  if (item.kind === 'unique_amount') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{p.merchant || item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {String(p.timestamp || '').slice(0, 10)} · {money(p.amount, p.currency)} · usually about {money(p.usual_amount, p.currency)}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
          Far from the usual amount for this merchant, so no name or place was applied. Is it a different kind of purchase?
        </div>
      </>
    )
  }
  if (item.kind === 'unnamed_place') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          visited {p.visits}× · {p.minutes} min in total · last {String(p.last_visited || '').slice(0, 10) || 'never'}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>The map has a circle here but no name yet.</div>
      </>
    )
  }
  if (item.kind === 'suspicious_jump') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {String(p.timestamp || '').slice(0, 16).replace('T', ' ')} UTC · about {p.distance_km} km{p.speed_kmh ? `, roughly ${p.speed_kmh} km/h` : ''}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
          Faster than a plane with no flight on record, so probably a bad GPS fix the noise checks missed.
        </div>
      </>
    )
  }
  if (item.kind === 'hr_spike') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {String(p.timestamp || '').slice(0, 16).replace('T', ' ')} UTC · {p.min_bpm} to {p.max_bpm} bpm, average {p.avg_bpm}{p.source ? ` · ${p.source}` : ''}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>Outside what a heart does, so probably a bad sensor reading.</div>
      </>
    )
  }
  if (item.kind === 'sleep_overlap') {
    return (
      <>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {p.overlaps} overlapping record{p.overlaps === 1 ? '' : 's'}{(p.sources || []).length ? ` · ${p.sources.join(', ')}` : ''}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
          Two sleep records cover the same time, so that night's sleep may be counted twice.
        </div>
      </>
    )
  }
  const simple = Object.entries(p).filter(([, v]) => ['string', 'number'].includes(typeof v)).slice(0, 5)
  return (
    <>
      <div style={{ fontWeight: 600 }}>{item.title}</div>
      {simple.length > 0 && (
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
          {simple.map(([k, v]) => `${k}: ${v}`).join(' · ')}
        </div>
      )}
    </>
  )
}

/**
 * The shared review queue for one domain. `actions(item)` may return extra buttons for a kind, such as "Name it…".
 * Resolve means "I dealt with it"; dismiss means "not a problem" and the finder will not raise it again.
 */
export default function ReviewQueue({ domain, actions, onChange }) {
  const { data, error, loading, reload } = usePolling(`/api/review-queue?domain=${domain}&status=open&limit=100`, 30000)
  const [busy, setBusy] = useState(null)
  const { showToast, Toast } = useToast()
  const items = data?.items || []

  const act = async (item, action) => {
    setBusy(item.id)
    try {
      const r = await post(`/api/review-queue/${item.id}/${action}`, { resolution: action === 'dismiss' ? 'not a problem' : 'done' })
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      await reload()
      onChange && onChange()
    } catch (e) {
      showToast(`Not saved: ${e.message}`, 'var(--red)')
    } finally {
      setBusy(null)
    }
  }

  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load the review queue: {error}</span></Card>
  if (loading) return <div className="dim">Loading…</div>
  if (items.length === 0) return <Card>Nothing to review. 🎉</Card>

  return (
    <div>
      {items.map((item) => (
        <Card key={item.id} style={{ marginBottom: 10, opacity: busy === item.id ? 0.6 : 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: '1 1 320px' }}><Summary item={item} /></div>
            <div style={{ textAlign: 'right' }}>
              <Badge variant="yellow">{item.kind.replaceAll('_', ' ')}</Badge>
              <div className="dim" style={{ fontSize: 11, marginTop: 4 }}>{agoLabel(item.created_at)}</div>
            </div>
          </div>
          <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {actions && actions(item)}
            <button className="btn btn-ghost btn-sm" disabled={busy === item.id} onClick={() => act(item, 'dismiss')}>
              Not a problem
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy === item.id} onClick={() => act(item, 'resolve')}>
              ✓ Done
            </button>
          </div>
        </Card>
      ))}
      <Toast />
    </div>
  )
}
