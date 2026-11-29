import { useState } from 'react'
import { apiFetch } from '../../api'
import { InterviewModal } from './InterviewModal'
import { MAX_ENTRY_DAYS, dayCount, fmtSpan, inputStyle } from './journalUtils'

const MOODS = [['', 'Mood: skip'], ['1', '1 · low'], ['2', '2'], ['3', '3 · neutral'], ['4', '4'], ['5', '5 · great']]

/**
 * Write one entry covering `days` (sorted ISO dates). Saved as a retro entry through
 * TravelNet's quick endpoint. `factsText` is the plain-text data for the draft/interview.
 */
export function WriteForm({ days, factsText, briefs = [], onSaved, showToast }) {
  const [text,    setText]    = useState('')
  const [mood,    setMood]    = useState('')
  const [tags,    setTags]    = useState('')
  const [drafted, setDrafted] = useState(false)
  const [busy,    setBusy]    = useState(null)      // 'draft' | 'save' | null
  const [chat,    setChat]    = useState(false)

  const start = days[0], end = days[days.length - 1]
  const span  = dayCount(start, end)
  const gaps  = span - days.length                   // unselected days inside the range
  const label = fmtSpan(start, end)

  async function draft(conversation) {
    setBusy('draft')
    try {
      const resp = await apiFetch('/api/journal/draft', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: label, facts: factsText, conversation, existing_text: text }),
      })
      const data = await resp.json()
      if (!resp.ok) {
        const warming = data?.detail?.error === 'compute_warming_up'
        showToast(warming ? "Trevor's compute is warming up. Try again in a minute." : `Draft failed: ${data?.detail || data?.error || resp.status}`, 'var(--red)')
        return
      }
      setText(data.draft); setDrafted(true)
      showToast('Draft ready. Read it, fix it, fill in the [?] gaps.', 'var(--green)')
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
    if (drafted) body.drafted = true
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
      </div>
      <textarea style={{ ...inputStyle, minHeight: 130, resize: 'vertical', lineHeight: 1.5 }} value={text}
        onChange={e => setText(e.target.value)} placeholder={`What do you remember about ${label}?`} />
      {drafted && <div style={{ fontSize: 11, color: 'var(--yellow)' }}>
        Started from an AI draft. It will be saved as your entry (marked "drafted") only when you press Save.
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
