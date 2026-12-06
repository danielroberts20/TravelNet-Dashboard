import { useEffect, useRef, useState, useCallback } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { apiFetch, apiUrl } from '../api'
import TrevorChart from '../components/TrevorChart'
import {
  STARTERS, CREATIVITY_KEY, historyForApi, replyMessage, retryFrom, workSummary, loadMessages, saveMessages,
  clampCreativity, loadCreativity, elapsedLabel, chatError, toolLabel,
} from '../trevorChat'

// The Trevor page: a full-height conversation with Trevor about the trip. Replies are Markdown (tables, lists, code,
// links); under each one, "How Trevor answered" lists the lookups it made and what it found, and any charts it drew.
// The conversation lives in this browser tab (sessionStorage); Creativity (the model temperature) in this browser.

const session = typeof window !== 'undefined' ? window.sessionStorage : null
const local = typeof window !== 'undefined' ? window.localStorage : null

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

function CopyButton({ text, label = 'Copy', className = 'tv-action' }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" className={className} onClick={async () => { if (await copyText(text)) { setDone(true); setTimeout(() => setDone(false), 1500) } }}>
      {done ? 'Copied' : label}
    </button>
  )
}

// Markdown pieces: links open in a new tab; code blocks get a copy button; tables scroll sideways on narrow screens.
const MD = {
  a: ({ node, ...p }) => <a {...p} target="_blank" rel="noopener noreferrer" />,
  table: ({ node, ...p }) => <div className="tv-table-wrap"><table {...p} /></div>,
  pre: ({ node, children, ...p }) => {
    const text = node?.children?.[0]?.children?.[0]?.value ?? ''
    return <div className="tv-code"><CopyButton text={text} className="tv-code-copy" /><pre {...p}>{children}</pre></div>
  },
}

function Sources({ sources }) {
  const photos = sources.filter(s => s.kind === 'photo')
  const others = sources.filter(s => s.kind !== 'photo')
  return (
    <div className="tv-sources">
      {photos.length > 0 && (
        <div className="tv-photos">
          {photos.slice(0, 12).map(p => (
            <a key={p.photo_id} href={apiUrl(`/api/photos/${p.photo_id}/full`)} target="_blank" rel="noopener noreferrer"
               className="tv-photo" title={p.date ? `Photo from ${p.date}` : 'Photo'}>
              <img src={apiUrl(`/api/photos/${p.photo_id}/thumb`)} alt={p.date ? `Photo from ${p.date}` : 'Photo'} loading="lazy" />
            </a>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <ul className="tv-source-list">
          {others.map((s, i) => (
            <li key={i}>
              {s.kind === 'doc'
                ? <><span className="tv-chip">Docs</span><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></>
                : <><span className="tv-chip">Journal</span>{s.date}{s.place ? ` · ${s.place}` : ''}</>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Work({ message }) {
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
      {message.sources.length > 0 && <Sources sources={message.sources} />}
    </details>
  )
}

function Message({ m, isLast, onRetry }) {
  if (m.role === 'user') {
    return <div className="tv-msg tv-msg--user"><div className="tv-bubble">{m.content}</div></div>
  }
  return (
    <div className="tv-msg tv-msg--assistant">
      <div className="tv-avatar" aria-hidden="true">T</div>
      <div className="tv-reply">
        <div className="tv-md"><ReactMarkdown remarkPlugins={[remarkGfm]} components={MD}>{m.content || '_No answer._'}</ReactMarkdown></div>
        {m.figures.map((f, i) => <TrevorChart key={i} spec={f} />)}
        <Work message={m} />
        <div className="tv-actions">
          <CopyButton text={m.content} />
          {isLast && <button type="button" className="tv-action" onClick={onRetry}>Retry</button>}
        </div>
      </div>
    </div>
  )
}

function Thinking({ since, onStop }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  return (
    <div className="tv-msg tv-msg--assistant">
      <div className="tv-avatar tv-avatar--busy" aria-hidden="true">T</div>
      <div className="tv-thinking" role="status">
        <span className="tv-dots"><i /><i /><i /></span>
        Trevor is looking into it · {elapsedLabel(now - since)}
        <button type="button" className="tv-action" onClick={onStop}>Stop</button>
      </div>
    </div>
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
  useEffect(() => {   // grow the input with its text, up to a limit
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 180) + 'px'
  }, [input])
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
            {messages.map((m, i) => <Message key={i} m={m} isLast={i === messages.length - 1 && !pending} onRetry={retry} />)}
            {pending && <Thinking since={pending.since} onStop={stop} />}
          </div>
        )}
      </div>

      <div className="tv-composer-wrap">
        {warming && <div className="tv-banner tv-banner--warn">Trevor's compute is warming up. A wake signal was sent; try again in a moment.
          {canRetry && <button type="button" className="tv-action" onClick={retry}>Try again</button>}</div>}
        {error && <div className="tv-banner tv-banner--error">{error}
          {canRetry && last?.role === 'user' && <button type="button" className="tv-action" onClick={retry}>Try again</button>}</div>}
        <div className="tv-composer">
          <textarea ref={inputRef} rows={1} value={input} placeholder="Ask Trevor about your trip…"
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
          <button type="button" className="tv-send" onClick={send} disabled={!!pending || !input.trim()} aria-label="Send">↑</button>
        </div>
        <div className="tv-composer-hint">Enter to send · Shift+Enter for a new line · kept in this tab until you close it</div>
      </div>
    </div>
  )
}
