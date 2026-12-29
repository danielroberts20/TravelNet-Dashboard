import { useEffect, useRef, useState } from 'react'
import { fitHeight, isSendKey } from '../../chatInput'
import { Button, Fold, Sheet } from '../../ui'
import { useNotice } from './Notice'
import { PhotoStrip } from './Photos'
import { combineBriefs, parseReply, send } from './journalUtils'

const DONE = /^That's enough to draft from/i

function Checked({ briefs, plan, lookups }) {
  const flags = briefs.flatMap((b) => b.flags)
  return (
    <Fold label="What Trevor checked" note={`${flags.length} stand-out, ${lookups.length} lookup${lookups.length === 1 ? '' : 's'}`}>
      <div>
        <h3 className="tn-sub">Stand-out in the data</h3>
        {flags.length ? <ul className="tn-bullets">{flags.map((f, i) => <li key={i}>{f}</li>)}</ul> : <p>Nothing unusual flagged.</p>}
        {plan && <><h3 className="tn-sub">Its plan</h3><p className="tn-entry-text">{plan}</p></>}
        <h3 className="tn-sub">Lookups</h3>
        {lookups.length ? lookups.map((c, i) => (
          <p key={i}>{c.tool} → {c.result}<span className="tn-cell-note">{c.what}</span></p>
        )) : <p>None yet.</p>}
        <Fold label="The full day brief it started from">
          <div>
            {briefs.flatMap((b) => b.sections).map((s, i) => (
              <div key={i}>
                <h3 className="tn-sub">{s.title}</h3>
                {s.lines.map((l, j) => <p key={j} className="tn-entry-text">{l}</p>)}
              </div>
            ))}
          </div>
        </Fold>
      </div>
    </Fold>
  )
}

/**
 * Interview about one or more days. Trevor investigates (visit history, spending, your earlier entries) before it asks
 * anything, then asks one question at a time. Nothing is saved from here except a place note you confirm; "Draft from
 * this chat" hands the answers back. It stays mounted while closed, so a reply that is on its way is not lost.
 */
export default function InterviewSheet({ open, onClose, label, briefs, onDraft }) {
  const [notice, notify] = useNotice()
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
      const data = await send('/api/journal/interview', 'POST', { date: label, brief: combineBriefs(briefs), history: hist })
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

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }) }, [history, busy, notes, open])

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
      await send(`/api/places/${n.placeId}`, 'PATCH', { notes: merged })
      if (place) place.notes = merged
      setNotes(list => list.map((x, i) => i === idx ? { ...x, status: 'saved' } : x))
      notify(`Saved a note on ${place?.label || 'the place'}.`)
    } catch (e) { notify(`Could not save the note: ${e.message}`, true) }
  }

  if (!open) return null
  return (
    <Sheet title={`Ask Trevor · ${label}`} onClose={onClose}>
      <div className="tn-trevor-box tn-tone-trevor">
      {briefs.some((b) => b.photos?.length) && (
        <PhotoStrip photos={briefs.flatMap((b) => b.photos || [])} tz={briefs[0]?.timezone} />
      )}
      <Checked briefs={briefs} plan={plan} lookups={lookups} />
      <div className="tn-chat" role="log" aria-label="Interview">
        {shown.length === 0 && !error && <p className="tn-foot">Trevor is checking the day&rsquo;s data and your history first…</p>}
        {shown.map((m, i) => <div key={i} className={`tn-bubble${m.role === 'user' ? ' tn-bubble-me' : ''}`}>{m.clean}</div>)}
        {busy && shown.length > 0 && <p className="tn-foot">Trevor is thinking…</p>}
        {notes.map((n, i) => (n.status === 'dismissed' ? null : (
          <div key={`n${i}`} className="tn-proposal">
            {n.status === 'saved'
              ? <p className="tn-tone-green tn-tone-text">Saved to {places[n.placeId]?.label}: “{n.text}”</p>
              : (
                <>
                  <p>Save this note to <b>{places[n.placeId]?.label || `place ${n.placeId}`}</b> so it isn&rsquo;t asked again?</p>
                  <p>“{n.text}”</p>
                  <div className="tn-actions">
                    <Button kind="tinted" tone="trevor" onClick={() => saveNote(n, i)}>Save note</Button>
                    <Button kind="plain" tone="trevor" onClick={() => setNotes((l) => l.map((x, j) => (j === i ? { ...x, status: 'dismissed' } : x)))}>Dismiss</Button>
                  </div>
                </>
              )}
          </div>
        )))}
        <div ref={endRef} />
      </div>
      {error && <p className="tn-note tn-tone-red">{error}</p>}
      <form onSubmit={submit}>
        <label className="tn-field">
          Your answer
          <textarea ref={boxRef} rows={1} value={input} onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (isSendKey(e)) { e.preventDefault(); submit(e) } }}
            placeholder="Answer, or write 'skip'" disabled={busy || shown.length === 0 || finished} />
        </label>
        <div className="tn-actions">
          <Button type="submit" tone="trevor" disabled={busy || !input.trim() || finished}>Send</Button>
          <Button kind={finished ? 'filled' : 'tinted'} tone="trevor" disabled={!answered || busy}
            onClick={() => onDraft(shown.map((m) => ({ role: m.role, content: m.clean })))}>Draft from this chat</Button>
          <Button kind="plain" tone="trevor" disabled={busy || shown.length === 0} onClick={startOver}>Start over</Button>
        </div>
      </form>
      <p className="tn-foot">{finished ? 'Got everything. Drafting…' : 'Trevor only asks; nothing is saved until you confirm a draft.'}</p>
      </div>
      {notice}
    </Sheet>
  )
}
