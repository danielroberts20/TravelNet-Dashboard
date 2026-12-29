import { useEffect, useRef, useState } from 'react'
import { Button, Field } from '../../ui'
import InterviewSheet from './InterviewSheet'
import { useNotice } from './Notice'
import { MAX_ENTRY_DAYS, dayCount, fmtSpan, send } from './journalUtils'

const STYLES = [['voice', 'Your voice'], ['notes', 'Short notes'], ['prose', 'Clean prose']]
const MOODS = [['', 'Skip'], ['1', '1 · low'], ['2', '2'], ['3', '3 · neutral'], ['4', '4'], ['5', '5 · great']]

/**
 * Write one entry covering `days` (sorted ISO dates). Saved as a retro entry through TravelNet's quick endpoint.
 * `factsText` is the plain-text data for the draft. `onBusyChange(busy)` reports when leaving would lose something:
 * unsaved text, the interview open, or a draft or save running.
 */
export default function WriteForm({ days, factsText, briefs = [], onSaved, onBusyChange }) {
  const [text, setText] = useState('')
  const [mood, setMood] = useState('')
  const [tags, setTags] = useState('')
  const [drafted, setDrafted] = useState(false)
  const [busy, setBusy] = useState(null)           // 'draft' | 'save' | null
  const [chat, setChat] = useState(false)
  const [style, setStyle] = useState('voice')
  const [original, setOriginal] = useState('')     // the draft exactly as generated, to learn from the edits
  const [missing, setMissing] = useState([])       // things only the user can add, from Trevor
  const [rules, setRules] = useState(0)
  const [notice, notify] = useNotice()
  const lastConv = useRef(null)                    // so Redraft reuses the same interview

  const busyNow = text.trim() !== '' || chat || busy != null
  useEffect(() => { onBusyChange?.(busyNow) }, [busyNow])   // eslint-disable-line react-hooks/exhaustive-deps

  const start = days[0], end = days[days.length - 1]
  const span = dayCount(start, end)
  const gaps = span - days.length                  // unselected days inside the range
  const label = fmtSpan(start, end)
  const tooLong = span > MAX_ENTRY_DAYS

  async function draft(conversation, { redraft = false } = {}) {
    setBusy('draft')
    if (!redraft) lastConv.current = conversation
    try {
      // A redraft starts from the data again; it must not treat the previous draft as the user's own words.
      const data = await send('/api/journal/draft', 'POST', {
        date: label, facts: factsText, conversation: redraft ? lastConv.current : conversation,
        existing_text: redraft ? '' : text, style,
      })
      setText(data.draft); setDrafted(true); setOriginal(data.draft)
      setMissing(data.gaps || []); setRules(data.rules_used || 0)
      notify('Draft ready. Read it and change anything that is not how you would say it.')
    } catch (e) { notify(`Draft failed: ${e.message}`, true) } finally { setBusy(null) }
  }

  async function save() {
    if (!text.trim()) return notify('Write something first.', true)
    if (/\[\?\]/.test(text) && !window.confirm('The text still contains [?] gaps. Save anyway?')) return undefined
    setBusy('save')
    const body = { text: text.trim(), covers_start: start, covers_end: end }
    if (mood) body.mood = Number(mood)
    if (tags.trim()) body.tags = tags.trim()
    if (drafted) { body.drafted = true; if (original) body.draft_original = original }
    try {
      onSaved?.(await send('/api/journal/entry', 'POST', body))
    } catch (e) { notify(`Not saved: ${e.message}`, true); setBusy(null) }
    return undefined
  }

  return (
    <div>
      <div className="tn-actions">
        <Button kind="tinted" tone="trevor" disabled={!!busy || briefs.length === 0} onClick={() => setChat(true)}>
          Ask Trevor about {days.length > 1 ? 'these days' : 'this day'}
        </Button>
        <Button kind="tinted" tone="trevor" disabled={!!busy} onClick={() => draft(null)}>{busy === 'draft' ? 'Drafting…' : 'Draft from the data'}</Button>
        {drafted && <Button kind="plain" tone="trevor" disabled={!!busy} onClick={() => draft(null, { redraft: true })}>Redraft</Button>}
      </div>
      <Field label="Draft style (a redraft replaces your text)" as="select" value={style} onChange={(e) => setStyle(e.target.value)}>
        {STYLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Field>
      <Field label={`What do you remember about ${label}?`} as="textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
      {missing.length > 0 && <p className="tn-note tn-tone-orange">Still to fill in: {missing.join(' · ')}</p>}
      {drafted && (
        <div className="tn-trevor-box tn-tone-trevor">
        <p className="tn-foot">
          Started from an AI draft; it is saved as your entry (marked &ldquo;drafted&rdquo;) only when you press Save.
          {rules > 0 ? ` Using ${rules} style rule${rules === 1 ? '' : 's'} learned from your edits.` : ''}
          {' '}What you change is learned (word-level corrections only; the texts themselves are never kept or sent).
        </p>
        </div>
      )}
      <div className="tn-fields">
        <Field label="Mood" as="select" value={mood} onChange={(e) => setMood(e.target.value)}>
          {MOODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Field>
        <Field label="Tags, comma separated (optional)" value={tags} onChange={(e) => setTags(e.target.value)} />
      </div>
      {days.length > 1 && (
        <p className={`tn-note${gaps || tooLong ? ' tn-tone-orange' : ''}`}>
          One entry covering {label} ({span} days{gaps ? `, including ${gaps} you did not select` : ''}).
          {tooLong && ` An entry can cover at most ${MAX_ENTRY_DAYS} days.`}
        </p>
      )}
      <div className="tn-actions">
        <Button disabled={!!busy || tooLong || !text.trim()} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save entry'}</Button>
      </div>
      <InterviewSheet open={chat} onClose={() => setChat(false)} label={label} briefs={briefs}
        onDraft={(turns) => { setChat(false); draft(turns) }} />
      {notice}
    </div>
  )
}
