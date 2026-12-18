import { useEffect, useState } from 'react'
import { apiJson } from '../api'
import { Card } from './Card'
import { Badge } from './Badge'
import { agoLabel } from '../hubStatus'

// "Trevor's brief": a few calm sentences about yesterday and what needs a look, written once a day by Trevor from facts
// TravelNet assembles. When insights are paused (the master switch or the monthly cap) the card keeps showing the last
// brief, marked paused. With no brief yet and insights off it stays out of the way.
export default function TrevorBriefCard() {
  const [data, setData] = useState(null)
  useEffect(() => {
    let alive = true
    apiJson('/api/trevor/brief').then(d => { if (alive && !d.error) setData(d) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (!data) return null
  const brief = data.insight?.brief
  if (!brief) return data.paused ? null : (
    <Card className="tv-insight" style={{ marginBottom: '24px' }}><div style={{ fontSize: '12px', color: 'var(--text-dim)' }}>Trevor's brief arrives each morning once it has run.</div></Card>
  )
  return (
    <>
      <div style={{ marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span className="card-title tv-insight-title">Trevor's brief</span>
        {data.paused && <Badge variant="yellow">paused</Badge>}
        <span style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{data.insight.subject} · written {agoLabel(data.insight.created_at)}</span>
      </div>
      <Card className="tv-insight" style={{ marginBottom: '24px' }}>
        <div style={{ fontSize: '14px', color: 'var(--text-hi)', marginBottom: brief.items.length ? '8px' : 0 }}>{brief.headline}</div>
        {brief.items.length > 0 && (
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', color: 'var(--text)' }}>
            {brief.items.map((i, n) => <li key={n}>{i.text}</li>)}
          </ul>
        )}
        {brief.highlight && <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-dim)' }}>{brief.highlight}</div>}
      </Card>
    </>
  )
}
