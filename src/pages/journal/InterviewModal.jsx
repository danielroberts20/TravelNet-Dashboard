import { useEffect, useRef, useState } from 'react'
import { Modal } from '../../components/Modal'
import { apiFetch } from '../../api'
import { combineBriefs, inputStyle, parseReply } from './journalUtils'
import { PhotoStrip } from './PhotoGallery'
import { fitHeight, isSendKey } from '../../chatInput'

const DONE = /^That's enough to draft from/i

function Checked({ briefs, plan, lookups }) {
  const flags = briefs.flatMap(b => b.flags)
  return (
    <details style={{ fontSize: 12, border: '1px solid var(--border2)', borderRadius: 6, padding: '6px 10px' }}>
      <summary style={{ cursor: 'pointer', color: 'var(--text-dim)' }}>
        What Trevor checked ({flags.length} stand-out, {lookups.length} lookup{lookups.length === 1 ? '' : 's'})
      </summary>
      <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <div className="dim" style={{ fontSize: 10, textTransform: 'uppercase' }}>Stand-out in the data</div>
          {flags.length ? flags.map((f, i) => <div key={i}>• {f}</div>) : <div className="dim">Nothing unusual flagged.</div>}
        </div>
        {plan && <div>
          <div className="dim" style={{ fontSize: 10, textTransform: 'uppercase' }}>Its plan</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{plan}</div>
        </div>}
        <div>
          <div className="dim" style={{ fontSize: 10, textTransform: 'uppercase' }}>Lookups</div>
          {lookups.length ? lookups.map((c, i) => (
            <div key={i} style={{ marginBottom: 4 }}>
              <span className="mono" style={{ color: 'var(--accent)' }}>{c.tool}</span> → {c.result}
              <div className="dim mono" style={{ fontSize: 11, wordBreak: 'break-word' }}>{c.what}</div>
            </div>
          )) : <div className="dim">None yet.</div>}
        </div>
        <details>
          <summary style={{ cursor: 'pointer', color: 'var(--text-dim)' }}>The full day brief it started from</summary>
          {briefs.flatMap(b => b.sections).map((s, i) => (
            <div key={i} style={{ marginTop: 6 }}>
              <div className="dim" style={{ fontSize: 10, textTransform: 'uppercase' }}>{s.title}</div>
              {s.lines.map((l, j) => <div key={j} className="mono" style={{ fontSize: 11, whiteSpace: 'pre-wrap' }}>{l}</div>)}
            </div>
          ))}
        </details>
      </div>
    </details>
  )
}

/**
 * Interview about one or more days. Trevor investigates (visit history, spending, your earlier
 * entries) before it asks anything, then asks one question at a time. Nothing is saved from here
 * except a place note you explicitly confirm; "Draft from this chat" hands the answers back.
 */
export function InterviewModal({ open, onClose, label, briefs, onDraft, showToast }) {
  const [history, setHistory] = useState([])      // raw turns; assistant turns keep their tags
  const [lookups, setLookups] = useState([])
  const [plan,    setPlan]    = useState(null)
  const [notes,   setNotes]   = useState([])      // proposed place notes {placeId, text, status}
  const [input,   setInput]   = useState('')
  const [busy,    setBusy]    = useState(false)
  const [error,   setError]   = useState(null)
  const started = useRef(false)
  const autoDrafted = useRef(false)
  const endRef  = useRef(null)
  const boxRef  = useRef(null)

  async function turn(before, answer) {
    const hist = answer ? [...before, { role: 'user', content: answer }] : before
    if (answer) setHistory(hist)
    setBusy(true); setError(null)
    try {
      const resp = await apiFetch('/api/journal/interview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: label, brief: combineBriefs(briefs), history: hist }),
      })
      const data = await resp.json()
      if (!resp.ok) {
        const warming = data?.detail?.error === 'compute_warming_up'
        setError(warming ? "Trevor's compute is warming up. Try again in a minute." : (data?.detail || data?.error || `Error ${resp.status}`))
        return
      }
      const parsed = parseReply(data.response)
      setHistory([...hist, { role: 'assistant', content: data.response }])
      setLookups(l => [...l, ...(data.checked || [])])
      if (parsed.plan) setPlan(parsed.plan)
      if (parsed.notes.length) setNotes(n => [...n, ...parsed.notes
        .filter(x => !n.some(y => y.placeId === x.placeId && y.text === x.text))
        .map(x => ({ ...x, status: 'proposed' }))])
    } catch (e) {
      setError(String(e.message || e))
    } finally { setBusy(false) }
  }

  // The chat survives closing the window (and the day modal): it is kept per day in sessionStorage
  // and only cleared by "Start over" or when the browser tab closes.
  const key = `trevor-chat:${label}`
  const restored = useRef(null)

  function startOver() {
    sessionStorage.removeItem(key)
    started.current = false; autoDrafted.current = false
    setHistory([]); setLookups([]); setPlan(null); setNotes([]); setInput(''); setError(null)
    started.current = true; turn([], null)
  }

  useEffect(() => {
    if (!open) return
    if (restored.current !== key) {
      restored.current = key
      try {
        const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
        if (saved?.history?.length) {
          started.current = true; autoDrafted.current = true   // a restored chat never re-drafts by itself
          setHistory(saved.history); setLookups(saved.lookups || []); setPlan(saved.plan || null); setNotes(saved.notes || [])
          return
        }
      } catch { /* ignore a corrupt save */ }
    }
    if (!started.current) { started.current = true; turn([], null) }
  }, [open, key])   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (history.length) sessionStorage.setItem(key, JSON.stringify({ history, lookups, plan, notes }))
  }, [history, lookups, plan, notes])   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [history, busy, notes])

  const shown = history.map(m => ({ ...m, clean: m.role === 'assistant' ? parseReply(m.content).clean : m.content }))
  const answered = shown.some(m => m.role === 'user')
  const finished = shown.length > 0 && DONE.test(shown[shown.length - 1].clean)
  const places = Object.fromEntries(briefs.flatMap(b => b.places).map(p => [p.id, p]))

  // Once Trevor says it has everything, draft straight away instead of waiting for a button press.
  useEffect(() => {
    if (finished && answered && !busy && !autoDrafted.current) {
      autoDrafted.current = true
      onDraft(shown.map(m => ({ role: m.role, content: m.clean })))
    }
  }, [finished, answered, busy])   // eslint-disable-line react-hooks/exhaustive-deps

  // The answer box grows with what is typed (up to a limit, then it scrolls); an empty box is one line again.
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = fitHeight(el.scrollHeight) + 'px'
  }, [input, open])

  async function submit(e) {
    e.preventDefault()
    const text = input.trim()
    if (!text || busy) return
    setInput('')
    await turn(history, text)
  }

  async function saveNote(n, idx) {
    const place = places[n.placeId]
    const merged = place?.notes ? `${place.notes}\n${n.text}` : n.text
    try {
      const resp = await apiFetch(`/api/places/${n.placeId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notes: merged }),
      })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      if (place) place.notes = merged
      setNotes(list => list.map((x, i) => i === idx ? { ...x, status: 'saved' } : x))
      showToast(`Saved a note on ${place?.label || 'the place'}.`, 'var(--green)')
    } catch (e) { showToast(`Could not save the note: ${e.message}`, 'var(--red)') }
  }

  return (
    <Modal open={open} onClose={onClose} title={`Ask Trevor · ${label}`} width="660px">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {briefs.some(b => b.photos?.length) && (
          <div>
            <div className="dim" style={{ fontSize: 11, marginBottom: 4 }}>Photos from {briefs.length > 1 ? 'these days' : 'this day'}</div>
            <PhotoStrip photos={briefs.flatMap(b => b.photos || [])} tz={briefs[0]?.timezone} />
          </div>
        )}
        <Checked briefs={briefs} plan={plan} lookups={lookups} />
        <div style={{ minHeight: 140, maxHeight: '36vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {shown.length === 0 && !error && <div className="dim" style={{ fontSize: 12 }}>Trevor is checking the day's data and your history first…</div>}
          {shown.map((m, i) => (
            <div key={i} style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', whiteSpace: 'pre-wrap',
              background: m.role === 'user' ? 'var(--accent-lo)' : 'var(--bg)', border: '1px solid var(--border2)',
              borderRadius: 8, padding: '8px 12px', fontSize: 13, color: 'var(--text-hi)',
            }}>{m.clean}</div>
          ))}
          {busy && shown.length > 0 && <div className="dim" style={{ fontSize: 12 }}>Trevor is thinking…</div>}
          {notes.map((n, i) => n.status === 'dismissed' ? null : (
            <div key={`n${i}`} style={{ border: '1px dashed var(--yellow)', borderRadius: 6, padding: '8px 10px', fontSize: 12 }}>
              {n.status === 'saved'
                ? <span style={{ color: 'var(--green)' }}>Saved to {places[n.placeId]?.label}: “{n.text}”</span>
                : <>
                    <div>Save this note to <b>{places[n.placeId]?.label || `place ${n.placeId}`}</b> so it isn't asked again?</div>
                    <div style={{ margin: '4px 0 6px' }}>“{n.text}”</div>
                    <button className="btn btn-primary" style={{ fontSize: 11 }} onClick={() => saveNote(n, i)}>Save note</button>{' '}
                    <button className="btn btn-ghost" style={{ fontSize: 11 }}
                      onClick={() => setNotes(l => l.map((x, j) => j === i ? { ...x, status: 'dismissed' } : x))}>Dismiss</button>
                  </>}
            </div>
          ))}
          <div ref={endRef} />
        </div>
        {error && <div style={{ color: 'var(--red)', fontSize: 12 }}>{String(error)}</div>}
        <form onSubmit={submit} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <textarea ref={boxRef} rows={1} style={{ ...inputStyle, resize: 'none', lineHeight: 1.45, overflowY: 'auto',
              whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit' }}
            value={input} onChange={e => setInput(e.target.value)} aria-label="Your answer"
            onKeyDown={e => { if (isSendKey(e)) { e.preventDefault(); submit(e) } }}
            placeholder="Answer, or write 'skip'. Enter sends, Shift+Enter adds a line."
            disabled={busy || shown.length === 0 || finished} />
          <button className="btn btn-primary" disabled={busy || !input.trim() || finished}>Send</button>
        </form>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span className="dim" style={{ fontSize: 11 }}>
            {finished ? 'Got everything. Drafting…' : 'Trevor only asks; nothing is saved until you confirm a draft.'}
          </span>
          <button className="btn btn-ghost" disabled={busy || shown.length === 0} onClick={startOver}>Start over</button>
          <button className={`btn ${finished ? 'btn-primary' : 'btn-ghost'}`} disabled={!answered || busy}
            onClick={() => onDraft(shown.map(m => ({ role: m.role, content: m.clean })))}>Draft from this chat</button>
        </div>
      </div>
    </Modal>
  )
}
