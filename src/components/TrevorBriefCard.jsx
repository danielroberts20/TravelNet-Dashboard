import { useEffect, useState } from 'react'
import { apiJson } from '../api'
import { Card } from './Card'
import { Badge } from './Badge'
import { agoLabel } from '../hubStatus'

// Small emoji per kind of fact, chosen here (not by the model) from the FACTS key each item rests on.
export function emojiFor(fact = '') {
  const f = fact.toLowerCase()
  if (f.startsWith('needs_you')) return '📌'
  if (f.startsWith('system')) return '🟢'
  if (/sleep/.test(f)) return '😴'
  if (/step|distance|walk/.test(f)) return '👟'
  if (/spend|gbp|transaction/.test(f)) return '💷'
  if (/city|country|place|location/.test(f)) return '📍'
  if (/heart|hr|hrv/.test(f)) return '❤️'
  return '•'
}

// "Trevor's brief": a one-line headline, an optional highlight, and the supporting items behind a "Details" toggle, so the card
// stays small. When insights are paused (the master switch or the monthly cap) it keeps the last brief, marked paused.
export default function TrevorBriefCard() {
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(false)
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
  const items = brief.items.filter(i => i.text.trim() !== brief.headline.trim())
  return (
    <>
      <div style={{ marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span className="card-title tv-insight-title">Trevor's brief</span>
        {data.paused && <Badge variant="yellow">paused</Badge>}
        <span style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{data.insight.subject} · {agoLabel(data.insight.created_at)}</span>
      </div>
      <Card className="tv-insight" style={{ marginBottom: '24px', padding: '12px 16px' }}>
        <div style={{ fontSize: '14px', color: 'var(--text-hi)' }}>{brief.headline}</div>
        {brief.highlight && <div style={{ marginTop: '6px', fontSize: '12px', color: 'var(--text-dim)' }}>✨ {brief.highlight}</div>}
        {items.length > 0 && (
          <>
            <button className="tv-insight-toggle" onClick={() => setOpen(o => !o)} aria-expanded={open}>
              {open ? '▾' : '▸'} Details ({items.length})
            </button>
            {open && (
              <ul className="tv-insight-list">
                {items.map((i, n) => <li key={n}><span aria-hidden>{emojiFor(i.fact)}</span> {i.text}</li>)}
              </ul>
            )}
          </>
        )}
      </Card>
    </>
  )
}
