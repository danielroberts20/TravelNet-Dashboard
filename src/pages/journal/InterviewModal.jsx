import { useEffect, useRef, useState } from 'react'
import { Modal } from '../../components/Modal'
import { apiFetch } from '../../api'
import { inputStyle } from './journalUtils'

const seedMessage = (label, facts) =>
  `I'm trying to remember ${label} so I can fill in my journal. Here is what TravelNet recorded:\n\n${facts}\n\n` +
  `Interview me about it: ask ONE short question at a time (at most 5 in total), starting with the most ` +
  `interesting thing in the data. Don't guess or fill in gaps yourself and don't call tools unless you need a fact. ` +
  `Ask your first question now.`

/**
 * Short chat with Trevor about one day. The first message (the data + instructions) is sent
 * automatically and hidden; "Draft from this chat" hands the answers back to the writing form.
 */
export function InterviewModal({ open, onClose, label, facts, onDraft }) {
  const [history, setHistory] = useState([])   // [{role, content}], index 0 is the hidden seed
  const [input,   setInput]   = useState('')
  const [busy,    setBusy]    = useState(false)
  const [error,   setError]   = useState(null)
  const started = useRef(false)
  const endRef  = useRef(null)

  async function send(message, current) {
    setBusy(true); setError(null)
    try {
      const resp = await apiFetch('/api/trevor/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history: current, reasoning_freedom: 3 }),
      })
      const data = await resp.json()
      if (!resp.ok) {
        const warming = data?.detail?.error === 'compute_warming_up'
        setError(warming ? "Trevor's compute is warming up. Try again in a minute." : (data?.detail || data?.error || `Error ${resp.status}`))
        return false
      }
      setHistory(data.history)
      return true
    } catch (e) {
      setError(String(e.message || e)); return false
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!open) { started.current = false; setHistory([]); setInput(''); setError(null); return }
    if (!started.current) { started.current = true; send(seedMessage(label, facts), []) }
  }, [open])   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [history, busy])

  const shown = history.slice(1)                      // hide the seed
  const answered = shown.some(m => m.role === 'user')

  async function submit(e) {
    e.preventDefault()
    const text = input.trim()
    if (!text || busy) return
    setInput('')
    await send(text, history)
  }

  return (
    <Modal open={open} onClose={onClose} title={`Ask Trevor · ${label}`} width="620px">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ minHeight: 160, maxHeight: '38vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {shown.length === 0 && !error && <div className="dim" style={{ fontSize: 12 }}>Trevor is reading the day's data…</div>}
          {shown.map((m, i) => (
            <div key={i} style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', whiteSpace: 'pre-wrap',
              background: m.role === 'user' ? 'var(--accent-lo)' : 'var(--bg)', border: '1px solid var(--border2)',
              borderRadius: 8, padding: '8px 12px', fontSize: 13, color: 'var(--text-hi)',
            }}>{m.content}</div>
          ))}
          {busy && shown.length > 0 && <div className="dim" style={{ fontSize: 12 }}>Trevor is typing…</div>}
          <div ref={endRef} />
        </div>
        {error && <div style={{ color: 'var(--red)', fontSize: 12 }}>{String(error)}</div>}
        <form onSubmit={submit} style={{ display: 'flex', gap: 8 }}>
          <input style={inputStyle} value={input} onChange={e => setInput(e.target.value)}
            placeholder="Answer, or write 'skip'…" disabled={busy || shown.length === 0} />
          <button className="btn btn-primary" disabled={busy || !input.trim()}>Send</button>
        </form>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="dim" style={{ fontSize: 11 }}>Trevor only asks; nothing is saved until you confirm a draft.</span>
          <button className="btn btn-ghost" disabled={!answered || busy}
            onClick={() => onDraft(shown)}>Draft from this chat</button>
        </div>
      </div>
    </Modal>
  )
}
