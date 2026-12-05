import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { Modal } from './Modal'
import { apiFetch } from '../api'
import { HELP_MAX, cleanSources, historyFor, validQuestion } from '../help'

// "Ask the docs": questions about how TravelNet works, answered by Trevor from the PUBLIC documentation only
// (its /help/ask route has no access to the database, journal or photos). Each answer lists the pages it used.
export default function HelpBox({ open, onClose }) {
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState([])          // [{ role, content, sources }]
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const ask = async () => {
    if (!validQuestion(question) || busy) return
    const q = question.trim()
    setBusy(true); setError(null)
    try {
      const resp = await apiFetch('/api/help/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, history: historyFor(turns) }),
      })
      const body = await resp.json().catch(() => ({}))
      if (!resp.ok) throw new Error(body.error || body.detail || `HTTP ${resp.status}`)
      setTurns(t => [...t, { role: 'user', content: q },
                          { role: 'assistant', content: String(body.answer || ''), sources: cleanSources(body.sources) }])
      setQuestion('')
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }

  const link = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>

  return (
    <Modal open={open} onClose={onClose} title="Ask the docs" width="640px">
      <div style={{ fontSize: '12px', color: 'var(--text-dim)', marginBottom: '12px' }}>
        How TravelNet, the Dashboard, Trevor and the Watchdog work, answered from the public documentation (not from your data).
      </div>
      {turns.map((t, i) => (
        <div key={i} style={{ marginBottom: '12px' }}>
          {t.role === 'user'
            ? <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-hi)' }}>{t.content}</div>
            : <div style={{ fontSize: '13px', lineHeight: 1.5 }}>
                <ReactMarkdown components={{ a: link }}>{t.content}</ReactMarkdown>
                {t.sources?.length > 0 && (
                  <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
                    Sources: {t.sources.map((s, j) => (
                      <span key={s.url}>{j > 0 && ' · '}<a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></span>
                    ))}
                  </div>
                )}
              </div>}
        </div>
      ))}
      {error && <div style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '8px' }}>{error}</div>}
      <textarea value={question} maxLength={HELP_MAX} rows={2} aria-label="Question"
        placeholder="e.g. How is the day-to-day correlation computed?"
        onChange={e => setQuestion(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }}
        style={{ width: '100%', boxSizing: 'border-box', marginBottom: '8px' }} />
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !validQuestion(question)} onClick={ask}>
        {busy ? 'Searching the docs…' : 'Ask'}
      </button>
    </Modal>
  )
}
