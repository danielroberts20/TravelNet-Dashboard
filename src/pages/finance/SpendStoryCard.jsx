import { useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { Card } from '../../components/Card'
import { agoLabel } from '../../hubStatus'

// Trevor's weekly spending story for the Finance overview: one sentence up front, the detail behind a toggle.
// Hidden until the first story exists.
export default function SpendStoryCard() {
  const [item, setItem] = useState(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let alive = true
    apiJson('/api/trevor/spend-story').then((d) => { if (alive && d.items?.[0]?.explanation) setItem(d.items[0]) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (!item) return null
  const e = item.explanation
  return (
    <>
      <div style={{ marginBottom: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
        <span className="card-title tv-insight-title">💷 Trevor's weekly spend story</span>
        <span className="dim" style={{ fontSize: 11 }}>{item.subject.replace('weekly:', 'week to ')} · {agoLabel(item.created_at)}</span>
      </div>
      <Card className="tv-insight" style={{ marginBottom: 20, padding: '12px 16px' }}>
        <div style={{ fontSize: 14, color: 'var(--text-hi)' }}>{e.summary}</div>
        {(e.reasons.length > 0 || e.uncertainty) && (
          <>
            <button className="tv-insight-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              {open ? '▾' : '▸'} Details ({e.reasons.length})
            </button>
            {open && (
              <ul className="tv-insight-list">
                {e.reasons.map((r, i) => <li key={i}>• {r.text}</li>)}
                {e.uncertainty && <li className="dim">{e.uncertainty}</li>}
              </ul>
            )}
          </>
        )}
      </Card>
    </>
  )
}
