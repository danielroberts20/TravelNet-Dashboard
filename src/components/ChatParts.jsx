import { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { apiUrl } from '../api'
import { elapsedLabel, CITE_HREF, SPEC_HREF, citeLabel, citePreview } from '../trevorChat'
import { dayLabel } from '../time'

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

// With `cites` (from parseReply in trevorChat.js), links to "#cite-<id>" become citation markers and links to "#spec"
// become speculation asides. Without it (the Ask the docs panel), links are plain links.
export function Markdown({ children, cites }) {
  const components = useMemo(() => {
    if (!cites) return MD
    const byId = new Map(cites.map(c => [c.id, c]))
    return {
      ...MD,
      a: ({ node, href, children: kids, ...p }) => {
        if (href?.startsWith(CITE_HREF)) {
          const c = byId.get(href.slice(CITE_HREF.length))
          return c ? <Cite cite={c} /> : null
        }
        if (href === SPEC_HREF) {
          return <span className="tv-spec" title="Speculation: Trevor's reasoning beyond what the data shows">{kids}</span>
        }
        return MD.a({ node, href, children: kids, ...p })
      },
    }
  }, [cites])
  return <div className="tv-md"><ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{children || '_No answer._'}</ReactMarkdown></div>
}

const POP_WIDTH = 380

// A numbered citation: hovering (or focusing) shows the entry's date, place and opening lines; clicking pins it open
// with the whole entry. Esc or clicking elsewhere closes it.
export function Cite({ cite }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = e => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.blur() } }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  // Keep the card inside the reply column: centred on the marker where there is room, else pushed in from the edge.
  const [left, setLeft] = useState(null)
  function place() {
    const el = ref.current
    if (!el) return
    const box = (el.closest('.tv-md') || document.body).getBoundingClientRect()
    const m = el.getBoundingClientRect()
    const w = Math.min(POP_WIDTH, box.width)
    const x = Math.max(box.left, Math.min(m.left + m.width / 2 - w / 2, box.right - w))
    setLeft({ left: Math.round(x - m.left), width: w })
  }
  const s = cite.source
  const text = s?.text || ''
  return (
    <span className={'tv-cite' + (open ? ' tv-cite--open' : '')} ref={ref} onMouseEnter={place} onFocus={place}>
      <button type="button" className="tv-cite-mark" aria-expanded={open} onClick={() => { place(); setOpen(o => !o) }}
              aria-label={`Source ${cite.n}: ${citeLabel(s)}`}>{cite.n}</button>
      <span className="tv-cite-pop" role="tooltip" style={left || undefined}>
        <span className="tv-cite-head"><span className="tv-chip">Journal</span>{citeLabel(s)}</span>
        {text
          ? <span className="tv-cite-text">{open ? text : citePreview(text)}</span>
          : <span className="tv-cite-text tv-cite-text--none">
              {s ? 'This entry\'s text was not sent with the reply (an older Trevor).' : 'Trevor cited an entry that is not among the sources it found.'}
            </span>}
        {!open && text.length > 280 && <span className="tv-cite-more">Click to read the whole entry</span>}
      </span>
    </span>
  )
}

// Photos as thumbnails (opening the full photo), journal entries by date (opening to their text, numbered when the
// reply cites them), doc pages as links.
export function Sources({ sources, numbers }) {
  const photos = sources.filter(s => s.kind === 'photo')
  const others = sources.filter(s => s.kind !== 'photo')
  return (
    <div className="tv-sources">
      {photos.length > 0 && (
        <div className="tv-photos">
          {photos.slice(0, 12).map(p => (
            <a key={p.photo_id} href={apiUrl(`/api/photos/${p.photo_id}/full`)} target="_blank" rel="noopener noreferrer"
               className="tv-photo" title={p.date ? `Photo from ${dayLabel(p.date)}` : 'Photo'}>
              <img src={apiUrl(`/api/photos/${p.photo_id}/thumb`)} alt={p.date ? `Photo from ${dayLabel(p.date)}` : 'Photo'} loading="lazy" />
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
                : <JournalSource s={s} n={numbers?.get(s.id)} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function JournalSource({ s, n }) {
  const head = <>{n ? <span className="tv-cite-mark tv-cite-mark--static">{n}</span> : null}<span className="tv-chip">Journal</span>{citeLabel(s)}</>
  if (!s.text) return <span className="tv-source-row">{head}</span>
  return (
    <details className="tv-source-entry">
      <summary className="tv-source-row">{head}</summary>
      <div className="tv-source-text">{s.text}</div>
    </details>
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
