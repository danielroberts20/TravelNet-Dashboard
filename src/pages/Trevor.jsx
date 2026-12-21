import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { apiFetch } from '../api'
import TrevorChart from '../components/TrevorChart'
import { CopyButton, Markdown, Sources, Thinking, Composer } from '../components/ChatParts'
import {
  STARTERS, CREATIVITY_KEY, historyForApi, replyMessage, retryFrom, workSummary, loadMessages, saveMessages,
  clampCreativity, loadCreativity, chatError, toolLabel, parseReply, citeNumbers,
} from '../trevorChat'

// The Trevor page: a full-height conversation with Trevor about the trip. Replies are Markdown (tables, lists, code,
// links); under each one, "How Trevor answered" lists the lookups it made and what it found, and any charts it drew.
// Trevor's tags (trevorChat.js parseReply): journal citations are numbered markers that show the entry, speculation
// is a marked aside, and its suggested follow-up questions are buttons under the latest reply.
// The conversation lives in this browser tab (sessionStorage); Creativity (the model temperature) in this browser.

const session = typeof window !== 'undefined' ? window.sessionStorage : null
const local = typeof window !== 'undefined' ? window.localStorage : null

function Work({ message, numbers }) {
  const summary = workSummary(message)
  if (!summary) return null
  return (
    <details className="tv-work">
      <summary>How Trevor answered <span className="tv-work-count">{summary}</span></summary>
      {message.steps.length > 0 && (
        <ol className="tv-steps">
          {message.steps.map((s, i) => (
            <li key={i}>
              <div className="tv-step-head"><span className="tv-chip">{toolLabel(s.tool)}</span><span className="tv-step-result">{s.result}</span></div>
              {s.what && (s.tool === 'query_db' || s.tool === 'create_figure'
                ? <code className="tv-step-sql">{s.what}</code>
                : <div className="tv-step-what">“{s.what}”</div>)}
            </li>
          ))}
        </ol>
      )}
      {message.sources.length > 0 && <Sources sources={message.sources} numbers={numbers} />}
    </details>
  )
}

function Message({ m, isLast, onRetry, onAsk }) {
  const reply = useMemo(() => (m.role === 'assistant' ? parseReply(m.content, m.sources) : null), [m])
  const numbers = useMemo(() => citeNumbers(reply?.cites), [reply])
  if (m.role === 'user') {
    return <div className="tv-msg tv-msg--user"><div className="tv-bubble">{m.content}</div></div>
  }
  return (
    <div className="tv-msg tv-msg--assistant">
      <div className="tv-avatar" aria-hidden="true">T</div>
      <div className="tv-reply">
        <Markdown cites={reply.cites}>{reply.markdown}</Markdown>
        {m.figures.map((f, i) => <TrevorChart key={i} spec={f} />)}
        <Work message={m} numbers={numbers} />
        <div className="tv-actions">
          <CopyButton text={reply.plain} />
          {isLast && <button type="button" className="tv-action" onClick={onRetry}>Retry</button>}
        </div>
        {isLast && reply.next.length > 0 && (
          <div className="tv-next" role="group" aria-label="Suggested questions">
            {reply.next.map(q => (
              <button key={q} type="button" className="tv-next-btn" onClick={() => onAsk(q)}>{q}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

const INSIGHTS_KEY = 'TREVOR_INSIGHTS_ENABLED'

// Master switch for Trevor-powered insights (a runtime setting, no restart). Off means no background model calls;
// chat and the journal interview are not affected.
function InsightsSwitch() {
  const [on, setOn] = useState(null)       // null while loading or unreadable
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    apiFetch('/api/config').then(r => r.json()).then(d => setOn(d?.[INSIGHTS_KEY]?.value ?? null)).catch(() => setOn(null))
  }, [])
  async function toggle(value) {
    setBusy(true)
    try {
      const resp = await apiFetch('/api/config', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: INSIGHTS_KEY, value }),
      })
      if (resp.ok) setOn(value)
    } finally { setBusy(false) }
  }
  if (on === null) return null
  return (
    <>
      <label className="tv-settings-row">
        <span>Insights <b>{on ? 'on' : 'paused'}</b></span>
        <input type="checkbox" checked={on} disabled={busy} onChange={e => toggle(e.target.checked)} />
      </label>
      <p className="tv-settings-help">Background briefs, explanations and proposals. Paused means no background model calls, so no spend; chat and the journal interview keep working.</p>
    </>
  )
}

const nf = new Intl.NumberFormat('en-GB')

function SharedWithModel() {
  const [days, setDays] = useState(7)
  const [data, setData] = useState(undefined)      // undefined while loading, null when unavailable
  useEffect(() => {
    let live = true
    apiFetch(`/api/trevor/audit?days=${days}`).then(r => r.ok ? r.json() : null).then(d => { if (live) setData(d && !d.error ? d : null) })
      .catch(() => { if (live) setData(null) })
    return () => { live = false }
  }, [days])
  if (data === undefined) return null
  const top = (o, n) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n)
  return (
    <>
      <div className="tv-settings-row">
        <span>Shared with OpenAI <b>last {days} days</b></span>
        <select value={days} onChange={e => setDays(Number(e.target.value))} aria-label="Period">
          <option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option>
        </select>
      </div>
      {data === null ? <p className="tv-settings-help">The audit record is unavailable right now.</p> : (
        <p className="tv-settings-help">
          {nf.format(data.llm_calls)} model calls ({nf.format(data.prompt_tokens)} tokens in, {nf.format(data.completion_tokens)} out),
          {' '}{nf.format(data.rows_sent)} database rows shown to the model, {nf.format(data.journal_hits)} journal and {nf.format(data.photo_hits)} photo
          {' '}search results{data.embedded_chars ? `, ${nf.format(data.embedded_chars)} characters embedded` : ''}.
          {top(data.tables, 5).length > 0 && <> Tables read: {top(data.tables, 5).map(([t, n]) => `${t} (${n})`).join(', ')}.</>}
          {' '}Counts only: no questions, answers or entries are stored here.
        </p>
      )}
    </>
  )
}

function Settings({ creativity, setCreativity, onClose }) {
  return (
    <div className="tv-settings" role="dialog" aria-label="Trevor settings">
      <label className="tv-settings-row">
        <span>Creativity <b>{creativity}</b></span>
        <input type="range" min={0} max={10} step={1} value={creativity} onChange={e => setCreativity(clampCreativity(e.target.value))} />
      </label>
      <p className="tv-settings-help">Higher gives freer wording. The facts still come from your data.</p>
      <InsightsSwitch />
      <SharedWithModel />
      <button type="button" className="tv-action" onClick={onClose}>Done</button>
    </div>
  )
}

export default function Trevor() {
  const [messages, setMessages] = useState(() => loadMessages(session))
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(null)       // {since} while waiting for a reply
  const [error, setError] = useState('')
  const [warming, setWarming] = useState(false)
  const [status, setStatus] = useState(null)          // null | 'ok' | 'error'
  const [creativity, setCreativityState] = useState(() => loadCreativity(local))
  const [settingsOpen, setSettingsOpen] = useState(false)
  const scrollRef = useRef(null)
  const inputRef = useRef(null)
  const abortRef = useRef(null)

  useEffect(() => {
    apiFetch('/api/trevor/health').then(r => r.json())
      .then(d => setStatus(d.status === 'ok' ? 'ok' : 'error')).catch(() => setStatus('error'))
  }, [])
  useEffect(() => { saveMessages(session, messages) }, [messages])
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, pending])
  useEffect(() => () => abortRef.current?.abort(), [])

  function setCreativity(v) {
    setCreativityState(v)
    try { local?.setItem(CREATIVITY_KEY, String(v)) } catch { /* not kept */ }
  }

  const ask = useCallback(async (question, base) => {
    const q = question.trim()
    if (!q || pending) return
    setError(''); setWarming(false)
    const before = base ?? messages
    setMessages([...before, { role: 'user', content: q }])
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setPending({ since: Date.now() })
    try {
      const resp = await apiFetch('/api/trevor/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ message: q, history: historyForApi(before), reasoning_freedom: creativity }),
      })
      const data = await resp.json().catch(() => null)
      if (!resp.ok) {
        const e = chatError(resp.status, data)
        if (e.warming) setWarming(true); else setError(e.message)
        return
      }
      const reply = replyMessage(data)
      setMessages(ms => [...ms, reply])
    } catch (e) {
      if (e?.name !== 'AbortError') setError(e?.message || 'Trevor could not be reached.')
    } finally {
      abortRef.current = null
      setPending(null)
      inputRef.current?.focus()
    }
  }, [messages, pending, creativity])

  function send() {
    const q = input
    if (!q.trim() || pending) return
    setInput('')
    ask(q)
  }
  function stop() {
    abortRef.current?.abort()
    setError('Stopped. Trevor may still finish in the background, but this answer is discarded.')
  }
  function retry() {
    const r = retryFrom(messages)
    if (r) ask(r.question, r.messages)
  }
  function newChat() {
    abortRef.current?.abort()
    setMessages([]); setError(''); setWarming(false); setInput('')
    inputRef.current?.focus()
  }

  const last = messages.at(-1)
  const canRetry = !pending && last && (last.role === 'assistant' || error || warming)

  return (
    <div className="tv-page">
      <header className="tv-header">
        <div className="tv-ident">
          <div className="tv-avatar tv-avatar--lg" aria-hidden="true">T</div>
          <div>
            <h1>Trevor
              {status && <span className={'tv-status ' + (status === 'ok' ? 'ok' : 'down')} title={status === 'ok' ? 'Trevor is online' : 'Trevor is unreachable'} />}
            </h1>
            <p>Your trip, in conversation: journal, data, photos and the docs.</p>
          </div>
        </div>
        <div className="tv-header-actions">
          {messages.length > 0 && <button type="button" className="btn btn-ghost" onClick={newChat}>New chat</button>}
          <div className="tv-settings-anchor">
            <button type="button" className="btn btn-ghost" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(o => !o)} title="Settings">⚙</button>
            {settingsOpen && <Settings creativity={creativity} setCreativity={setCreativity} onClose={() => setSettingsOpen(false)} />}
          </div>
        </div>
      </header>

      <div className="tv-scroll" ref={scrollRef}>
        {messages.length === 0 && !pending ? (
          <div className="tv-empty">
            <div className="tv-avatar tv-avatar--xl" aria-hidden="true">T</div>
            <h2>What would you like to know?</h2>
            <p>Trevor reads your journal, your trip data and your photos, and can draw charts. Each answer shows how it was found.</p>
            <div className="tv-starters">
              {STARTERS.map(s => (
                <button key={s.label} type="button" className="tv-starter" onClick={() => ask(s.label)}>
                  <span className="tv-starter-label">{s.label}</span>
                  <span className="tv-starter-hint">{s.hint}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="tv-thread">
            {messages.map((m, i) => <Message key={i} m={m} isLast={i === messages.length - 1 && !pending} onRetry={retry} onAsk={q => ask(q)} />)}
            {pending && <Thinking since={pending.since} onStop={stop} />}
          </div>
        )}
      </div>

      <div className="tv-composer-wrap">
        {warming && <div className="tv-banner tv-banner--warn">Trevor's compute is warming up. A wake signal was sent; try again in a moment.
          {canRetry && <button type="button" className="tv-action" onClick={retry}>Try again</button>}</div>}
        {error && <div className="tv-banner tv-banner--error">{error}
          {canRetry && last?.role === 'user' && <button type="button" className="tv-action" onClick={retry}>Try again</button>}</div>}
        <Composer value={input} onChange={setInput} onSend={send} busy={!!pending} inputRef={inputRef}
                  placeholder="Ask Trevor about your trip…" hint="Enter to send · Shift+Enter for a new line · kept in this tab until you close it" />
      </div>
    </div>
  )
}
