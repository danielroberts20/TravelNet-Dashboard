import { useEffect, useState } from 'react'
import { apiJson } from '../api'
import { Card } from './Card'
import { agoLabel } from '../hubStatus'
import { withWeekdays } from '../time'

const firstSentence = (t) => {
  const m = t.match(/^.*?[.!?](\s|$)/)
  return (m ? m[0] : t).trim()
}

// Trevor's short notes on flow runs that failed in the last two days. Collapsed to one line each; open a note for the detail.
// Hidden when there are none. The push alerts are unchanged; this only adds the "why".
export default function TriageCard() {
  const [items, setItems] = useState([])
  const [openId, setOpenId] = useState(null)
  const [all, setAll] = useState(false)
  useEffect(() => {
    let alive = true
    apiJson('/api/trevor/triage').then((d) => { if (alive && Array.isArray(d.items)) setItems(d.items.filter((i) => i.explanation)) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (items.length === 0) return null
  return (
    <>
      <div style={{ marginBottom: 8 }}>
        <button className="tv-insight-toggle tv-insight-title card-title" style={{ margin: 0 }} onClick={() => setAll(a => !a)} aria-expanded={all}>
          {all ? '▾' : '▸'} 🛠️ Recent failures, explained ({items.length})
        </button>
      </div>
      {all && (
        <Card className="tv-insight" style={{ marginBottom: 24, padding: '8px 16px' }}>
          {items.map((i) => (
            <div key={i.id} style={{ padding: '6px 0', fontSize: 13 }}>
              <button className="tv-insight-toggle" style={{ marginTop: 0, textAlign: 'left' }} onClick={() => setOpenId(openId === i.id ? null : i.id)} aria-expanded={openId === i.id}>
                {openId === i.id ? '▾' : '▸'} {withWeekdays(firstSentence(i.explanation.summary))} <span className="dim" style={{ fontSize: 11 }}>· {agoLabel(i.created_at)}</span>
              </button>
              {openId === i.id && (
                <div className="tv-insight-note" style={{ marginTop: 4 }}>
                  <div style={{ color: 'var(--text-hi)' }}>{withWeekdays(i.explanation.summary)}</div>
                  {i.explanation.reasons.map((r, n) => <div key={n} className="dim" style={{ fontSize: 12 }}>· {withWeekdays(r.text)}</div>)}
                </div>
              )}
            </div>
          ))}
        </Card>
      )}
    </>
  )
}
