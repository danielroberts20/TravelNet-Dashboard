import { useEffect, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { apiUrl } from '../api'
import { elapsedLabel } from '../trevorChat'

// The pieces the Trevor page and the Ask the docs panel share, so both read and behave the same: Markdown replies,
// copy buttons, the sources list, the waiting indicator and the composer. Styles: the .tv-* rules in index.css.

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

export function CopyButton({ text, label = 'Copy', className = 'tv-action' }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" className={className} onClick={async () => { if (await copyText(text)) { setDone(true); setTimeout(() => setDone(false), 1500) } }}>
      {done ? 'Copied' : label}
    </button>
  )
}

// Links open in a new tab; code blocks get a copy button; tables scroll sideways on narrow screens.
const MD = {
  a: ({ node, ...p }) => <a {...p} target="_blank" rel="noopener noreferrer" />,
  table: ({ node, ...p }) => <div className="tv-table-wrap"><table {...p} /></div>,
  pre: ({ node, children, ...p }) => {
    const text = node?.children?.[0]?.children?.[0]?.value ?? ''
    return <div className="tv-code"><CopyButton text={text} className="tv-code-copy" /><pre {...p}>{children}</pre></div>
  },
}

export function Markdown({ children }) {
  return <div className="tv-md"><ReactMarkdown remarkPlugins={[remarkGfm]} components={MD}>{children || '_No answer._'}</ReactMarkdown></div>
}

// Photos as thumbnails (opening the full photo), journal entries by date, doc pages as links.
export function Sources({ sources }) {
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

export function Thinking({ since, onStop, label = 'Trevor is looking into it', avatar = 'T' }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  return (
    <div className="tv-msg tv-msg--assistant">
      <div className="tv-avatar tv-avatar--busy" aria-hidden="true">{avatar}</div>
      <div className="tv-thinking" role="status">
        <span className="tv-dots"><i /><i /><i /></span>
        {label} · {elapsedLabel(now - since)}
        {onStop && <button type="button" className="tv-action" onClick={onStop}>Stop</button>}
      </div>
    </div>
  )
}

// The input bar: grows with its text (up to 180 px); Enter sends, Shift+Enter is a new line.
export function Composer({ value, onChange, onSend, busy, placeholder, inputRef, hint, maxLength }) {
  useEffect(() => {
    const el = inputRef?.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 180) + 'px'
  }, [value, inputRef])
  return (
    <>
      <div className="tv-composer">
        <textarea ref={inputRef} rows={1} value={value} placeholder={placeholder} maxLength={maxLength} aria-label="Question"
                  onChange={e => onChange(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSend() } }} />
        <button type="button" className="tv-send" onClick={onSend} disabled={busy || !value.trim()} aria-label="Send">↑</button>
      </div>
      {hint && <div className="tv-composer-hint">{hint}</div>}
    </>
  )
}
