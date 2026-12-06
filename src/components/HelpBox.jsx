import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch } from '../api'
import { CopyButton, Markdown, Sources, Thinking, Composer } from './ChatParts'
import { HELP_MAX, HELP_STARTERS, cleanSources, historyFor, validQuestion, loadTurns, saveTurns, retryTurn, asDocSources } from '../help'

// "Ask the docs": a panel that slides in from the right. Questions about how TravelNet, the Dashboard, Trevor and the
// Watchdog work, answered by Trevor from the PUBLIC documentation only (its /help/ask route has no access to the
// database, journal or photos). Each answer lists the pages it used. Same reading experience as the Trevor page
// (components/ChatParts.jsx); the conversation is kept in this tab.

const session = typeof window !== 'undefined' ? window.sessionStorage : null

export default function HelpBox({ open, onClose }) {
  const [turns, setTurns] = useState(() => loadTurns(session))
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState(null)
  const [error, setError] = useState('')
  const scrollRef = useRef(null)
  const inputRef = useRef(null)
  const abortRef = useRef(null)

  useEffect(() => { saveTurns(session, turns) }, [turns])
  useEffect(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight }, [turns, pending, open])
  // The parent passes a new onClose on every render (its clock ticks), so read it through a ref: the effect below
  // must run only when the panel opens, or it would pull focus back to the input every 30 seconds.
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => inputRef.current?.focus(), 50)
    const onKey = e => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', onKey)
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey) }
  }, [open])
  useEffect(() => () => abortRef.current?.abort(), [])

  const ask = useCallback(async (text, base) => {
    if (!validQuestion(text) || pending) return
    const q = text.trim()
    const before = base ?? turns
    setError('')
    setTurns([...before, { role: 'user', content: q }])
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setPending({ since: Date.now() })
    try {
      const resp = await apiFetch('/api/help/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ question: q, history: historyFor(before) }),
      })
      const body = await resp.json().catch(() => ({}))
      if (!resp.ok) throw new Error(body.error || (typeof body.detail === 'string' ? body.detail : '') || `HTTP ${resp.status}`)
      setTurns(t => [...t, { role: 'assistant', content: String(body.answer || ''), sources: cleanSources(body.sources) }])
    } catch (e) {
      if (e?.name !== 'AbortError') setError(e?.message || 'The docs could not be searched.')
    } finally {
      abortRef.current = null
      setPending(null)
      inputRef.current?.focus()
    }
  }, [turns, pending])

  function send() { const q = question; if (!validQuestion(q) || pending) return; setQuestion(''); ask(q) }
  function stop() { abortRef.current?.abort(); setError('Stopped.') }
  function retry() { const r = retryTurn(turns); if (r) ask(r.question, r.turns) }
  function newChat() { abortRef.current?.abort(); setTurns([]); setError(''); setQuestion(''); inputRef.current?.focus() }

  if (!open) return null
  const last = turns.at(-1)
  return (
    <div className="help-overlay" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <aside className="help-panel" role="dialog" aria-modal="true" aria-label="Ask the docs">
        <header className="help-header">
          <div className="tv-ident">
            <div className="tv-avatar tv-avatar--lg" aria-hidden="true">?</div>
            <div>
              <h2>Ask the docs</h2>
              <p>How the system works, from the public documentation. Never your data.</p>
            </div>
          </div>
          <div className="tv-header-actions">
            {turns.length > 0 && <button type="button" className="btn btn-ghost" onClick={newChat}>New</button>}
            <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </header>

        <div className="help-scroll" ref={scrollRef}>
          {turns.length === 0 && !pending ? (
            <div className="help-empty">
              <p>Ask how TravelNet, the Dashboard, Trevor or the Watchdog work. Answers cite the pages they come from.</p>
              <div className="help-starters">
                {HELP_STARTERS.map(q => (
                  <button key={q} type="button" className="tv-starter" onClick={() => ask(q)}>
                    <span className="tv-starter-label">{q}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="tv-thread">
              {turns.map((t, i) => t.role === 'user'
                ? <div key={i} className="tv-msg tv-msg--user"><div className="tv-bubble">{t.content}</div></div>
                : (
                  <div key={i} className="tv-msg tv-msg--assistant">
                    <div className="tv-avatar" aria-hidden="true">?</div>
                    <div className="tv-reply">
                      <Markdown>{t.content}</Markdown>
                      {t.sources.length > 0 && (
                        <div className="help-sources"><div className="help-sources-title">Sources</div><Sources sources={asDocSources(t.sources)} /></div>
                      )}
                      <div className="tv-actions">
                        <CopyButton text={t.content} />
                        {i === turns.length - 1 && !pending && <button type="button" className="tv-action" onClick={retry}>Retry</button>}
                      </div>
                    </div>
                  </div>
                ))}
              {pending && <Thinking since={pending.since} onStop={stop} label="Searching the docs" avatar="?" />}
            </div>
          )}
        </div>

        <div className="help-composer">
          {error && <div className="tv-banner tv-banner--error">{error}
            {!pending && last?.role === 'user' && <button type="button" className="tv-action" onClick={retry}>Try again</button>}</div>}
          <Composer value={question} onChange={setQuestion} onSend={send} busy={!!pending} inputRef={inputRef} maxLength={HELP_MAX}
                    placeholder="e.g. How is the day-to-day correlation computed?" hint="Enter to send · Esc to close" />
        </div>
      </aside>
    </div>
  )
}
