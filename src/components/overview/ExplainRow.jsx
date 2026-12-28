import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../api'

// "Explain this" for the three domain cards. The server works out why a card is warning and shows those reasons here;
// Trevor is sent the card's figures and the same reasons, and says what to do first. The reasons still show if Trevor
// cannot answer. Explanations are cached by Trevor, so asking twice about the same facts is free.
export default function ExplainRow({ cards }) {
  const [state, setState] = useState({})
  const ready = cards.filter((c) => c.lines.length > 0)
  if (ready.length === 0) return null

  async function ask(card) {
    setState((s) => ({ ...s, [card.key]: { busy: true } }))
    try {
      const day = new Date().toISOString().slice(0, 10)
      const d = await apiJson('/api/trevor/explain', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: `card:${card.key}:${day}`, facts: { card: card.title, date: day, lines: card.lines.map((l) => ({ label: l.label, value: l.headline, status: l.status })) } }),
      })
      const e = d.insight?.explanation
      const msg = d.status === 'paused' ? 'Insights are paused.' : d.status === 'unavailable' ? 'Trevor is not reachable.' : 'No explanation this time.'
      setState((s) => ({ ...s, [card.key]: { ...(e ? { e } : { msg }), why: d.why || [] } }))
    } catch {
      setState((s) => ({ ...s, [card.key]: { msg: 'Trevor is not reachable.' } }))
    }
  }

  return (
    <div style={{ margin: '-8px 0 24px', fontSize: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="tv-insight-title">Ask Trevor to explain:</span>
        {ready.map((c) => (
          <button key={c.key} className="btn btn-sm tv-insight-btn" disabled={state[c.key]?.busy} onClick={() => ask(c)}>
            {state[c.key]?.busy ? 'Thinking…' : c.title}
          </button>
        ))}
      </div>
      {ready.map((c) => {
        const s = state[c.key]
        if (!s || s.busy) return null
        return (
          <div key={c.key} className="tv-insight-note" style={{ marginTop: 8 }}>
            <strong>{c.title}</strong>{' '}
            {s.msg ? <span className="dim">{s.msg}</span> : <span>{s.e.summary}</span>}
            {(s.why || []).map((w) => (
              <div key={w.label} style={{ marginTop: 6 }}>
                <Link to={w.link} className="tv-insight-toggle">{w.label} →</Link>
                <ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>{w.lines.map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
            ))}
            {s.e && !s.why?.length && (s.e.reasons.length > 0 || s.e.uncertainty) && (
              <details style={{ marginTop: 4 }}>
                <summary className="tv-insight-toggle" style={{ display: 'inline' }}>Details</summary>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{s.e.reasons.map((r, i) => <li key={i}>{r.text}</li>)}</ul>
                {s.e.uncertainty && <div className="dim">{s.e.uncertainty}</div>}
              </details>
            )}
          </div>
        )
      })}
    </div>
  )
}
