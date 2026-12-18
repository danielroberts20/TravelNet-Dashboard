import { useEffect, useState } from 'react'
import { apiJson } from '../api'
import { Card } from './Card'
import { agoLabel } from '../hubStatus'

// Trevor's short notes on flow runs that failed in the last two days: what failed, one-off or repeating, what to check.
// Hidden when there are none. The push alerts are unchanged; this only adds the "why".
export default function TriageCard() {
  const [items, setItems] = useState([])
  useEffect(() => {
    let alive = true
    apiJson('/api/trevor/triage').then((d) => { if (alive && Array.isArray(d.items)) setItems(d.items.filter((i) => i.explanation)) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (items.length === 0) return null
  return (
    <>
      <div style={{ marginBottom: 8 }}><span className="card-title tv-insight-title">Recent failures, explained</span></div>
      <Card className="tv-insight" style={{ marginBottom: 24 }}>
        {items.map((i) => (
          <div key={i.id} style={{ marginBottom: 10, fontSize: 13 }}>
            <div style={{ color: 'var(--text-hi)' }}>{i.explanation.summary}</div>
            {i.explanation.reasons.map((r, n) => <div key={n} className="dim" style={{ fontSize: 12 }}>· {r.text}</div>)}
            <div className="dim" style={{ fontSize: 11 }}>{agoLabel(i.created_at)}</div>
          </div>
        ))}
      </Card>
    </>
  )
}
