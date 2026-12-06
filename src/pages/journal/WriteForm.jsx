import { useEffect, useRef, useState } from 'react'
import { apiFetch } from '../../api'
import { InterviewModal } from './InterviewModal'
import { MAX_ENTRY_DAYS, dayCount, fmtSpan, inputStyle } from './journalUtils'

const STYLES = [['voice', 'Your voice'], ['notes', 'Short notes'], ['prose', 'Clean prose']]
const MOODS = [['', 'Mood: skip'], ['1', '1 · low'], ['2', '2'], ['3', '3 · neutral'], ['4', '4'], ['5', '5 · great']]

/**
 * Write one entry covering `days` (sorted ISO dates). Saved as a retro entry through
 * TravelNet's quick endpoint. `factsText` is the plain-text data for the draft/interview.
 * `onBusyChange(busy)` reports when leaving would lose something: unsaved text, the interview open, a draft or save
 * running (the day modal pauses previous/next while busy).
 */
export function WriteForm({ days, factsText, briefs = [], onSaved, showToast, onBusyChange }) {
  const [text,    setText]    = useState('')
  const [mood,    setMood]    = useState('')
  const [tags,    setTags]    = useState('')
  const [drafted, setDrafted] = useState(false)
  const [busy,    setBusy]    = useState(null)      // 'draft' | 'save' | null
  const [chat,    setChat]    = useState(false)
  const [style,   setStyle]   = useState('voice')
  const [original, setOriginal] = useState('')      // the draft exactly as generated, to learn from the edits
  const [missing, setMissing] = useState([])      // things only the user can add, from Trevor
  const [rules,   setRules]   = useState(0)
  const lastConv = useRef(null)                     // so Redraft reuses the same interview

  const busyNow = text.trim() !== '' || chat || busy != null
  useEffect(() => { onBusyChange?.(busyNow) }, [busyNow])   // eslint-disable-line react-hooks/exhaustive-deps

  const start = days[0], end = days[days.length - 1]
  const span  = dayCount(start, end)
  const gaps  = span - days.length                   // unselected days inside the range
  const label = fmtSpan(start, end)

  async function draft(conversation, { redraft = false } = {}) {
    setBusy('draft')
    if (!redraft) lastConv.current = conversation
    try {
      const resp = await apiFetch('/api/journal/draft', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        // A redraft starts from the data again; it must not treat the previous draft as the user's own words.
        body: JSON.stringify({ date: label, facts: factsText, conversation: redraft ? lastConv.current : conversation,
          existing_text: redraft ? '' : text, style }),
      })
      const data = await resp.json()
      if (!resp.ok) {
        const warming = data?.detail?.error === 'compute_warming_up'
        showToast(warming ? "Trevor's compute is warming up. Try again in a minute." : `Draft failed: ${data?.detail || data?.error || resp.status}`, 'var(--red)')
        return
      }
      setText(data.draft); setDrafted(true); setOriginal(data.draft)
      setMissing(data.gaps || []); setRules(data.rules_used || 0)
      showToast('Draft ready. Read it and change anything that is not how you would say it.', 'var(--green)')
    } catch (e) { showToast(`Draft failed: ${e.message}`, 'var(--red)') }
    finally { setBusy(null) }
  }

  async function save() {
    if (!text.trim()) return showToast('Write something first.', 'var(--red)')
    if (/\[\?\]/.test(text) && !window.confirm('The text still contains [?] gaps. Save anyway?')) return
    setBusy('save')
    const body = { text: text.trim(), covers_start: start, covers_end: end }
    if (mood) body.mood = Number(mood)
    if (tags.trim()) body.tags = tags.trim()
    if (drafted) { body.drafted = true; if (original) body.draft_original = original }
    try {
      const resp = await apiFetch('/api/journal/entry', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) return showToast(`Not saved: ${data?.detail || data?.error || resp.status}`, 'var(--red)')
      showToast(data.duplicate ? 'Already saved.' : 'Saved.', 'var(--green)')
      onSaved?.(data)
    } catch (e) { showToast(`Not saved: ${e.message}`, 'var(--red)') }
    finally { setBusy(null) }
  }

  const tooLong = span > MAX_ENTRY_DAYS
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" disabled={!!busy || briefs.length === 0} onClick={() => setChat(true)}
          title={briefs.length === 0 ? 'Loading the day brief…' : ''}>Ask Trevor about {days.length > 1 ? 'these days' : 'this day'}</button>
        <button className="btn btn-ghost" disabled={!!busy} onClick={() => draft(null)}>
          {busy === 'draft' ? 'Drafting…' : 'Draft from the data'}
        </button>
        <select value={style} onChange={e => setStyle(e.target.value)} style={{ maxWidth: 140 }} title="Writing style for drafts">
          {STYLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {drafted && <button className="btn btn-ghost" disabled={!!busy} onClick={() => draft(null, { redraft: true })}
          title="Generate a fresh draft in the chosen style (your current text is replaced)">Redraft</button>}
      </div>
      <textarea style={{ ...inputStyle, minHeight: 130, resize: 'vertical', lineHeight: 1.5 }} value={text}
        onChange={e => setText(e.target.value)} placeholder={`What do you remember about ${label}?`} />
      {missing.length > 0 && <div style={{ fontSize: 12, color: 'var(--yellow)' }}>
        Still to fill in: {missing.join(' · ')}
      </div>}
      {drafted && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
        Started from an AI draft; it is saved as your entry (marked "drafted") only when you press Save.
        {rules > 0 ? ` Using ${rules} style rule${rules === 1 ? '' : 's'} learned from your edits.` : ''}
        {' '}What you change is learned (word-level corrections only; the texts themselves are never kept or sent).
      </div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <select value={mood} onChange={e => setMood(e.target.value)} style={{ maxWidth: 160 }}>
          {MOODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input style={inputStyle} value={tags} onChange={e => setTags(e.target.value)} placeholder="tags, comma separated (optional)" />
      </div>
      {days.length > 1 && (
        <div style={{ fontSize: 11, color: gaps || tooLong ? 'var(--yellow)' : 'var(--text-dim)' }}>
          One entry covering {label} ({span} days{gaps ? `, including ${gaps} you did not select` : ''}).
          {tooLong && ` An entry can cover at most ${MAX_ENTRY_DAYS} days.`}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn btn-primary" disabled={!!busy || tooLong || !text.trim()} onClick={save}>
          {busy === 'save' ? 'Saving…' : 'Save entry'}
        </button>
      </div>
      <InterviewModal open={chat} onClose={() => setChat(false)} label={label} briefs={briefs} showToast={showToast}
        onDraft={(turns) => { setChat(false); draft(turns) }} />
    </div>
  )
}
