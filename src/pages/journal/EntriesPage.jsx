import { useEffect, useState } from 'react'
import { apiUrl } from '../../api'
import { dateChange, dateConsequence, dateProblem } from '../../dayView'
import { usePolling } from '../../hooks/usePolling'
import { Button, Card, Empty, Field, Pill, Sheet, Skeleton } from '../../ui'
import DaySheet from './DaySheet'
import JournalScreen from './JournalScreen'
import { useNotice } from './Notice'
import { dayTitle, send } from './journalUtils'

function EditSheet({ entry, onClose, onSaved }) {
  const [text, setText] = useState(entry.text)
  const [rating, setRating] = useState(entry.rating ?? '')
  const [energy, setEnergy] = useState(entry.energy ?? '')
  const [tags, setTags] = useState(entry.tags ?? '')
  const [start, setStart] = useState(entry.covers_start)
  const [end, setEnd] = useState(entry.covers_end)
  const [busy, setBusy] = useState(false)
  const [notice, notify] = useNotice()
  const moved = start !== entry.covers_start || end !== entry.covers_end
  const problem = moved ? dateProblem(entry, start, end) : null
  const dirty = moved || text !== entry.text || String(rating) !== String(entry.rating ?? '')
    || String(energy) !== String(entry.energy ?? '') || tags !== (entry.tags ?? '')

  const close = () => { if (!dirty || window.confirm('Close without saving your changes?')) onClose() }

  async function save() {
    setBusy(true)
    try {
      await send(`/api/journal/entries/${encodeURIComponent(entry.id)}`, 'PATCH', {
        text, tags, rating: rating === '' ? null : Number(rating), energy: energy === '' ? null : Number(energy),
        ...dateChange(entry, start, end),
      })
      onSaved()
    } catch (e) { notify(`Failed: ${e.message}`, true); setBusy(false) }
  }

  return (
    <Sheet wide title="Edit entry" onClose={close}>
      <Field label="Text" as="textarea" rows={10} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="tn-fields">
        <Field label="Rating, 1 to 10" type="number" min="1" max="10" value={rating} onChange={(e) => setRating(e.target.value)} />
        <Field label="Energy, 1 to 5" type="number" min="1" max="5" value={energy} onChange={(e) => setEnergy(e.target.value)} />
      </div>
      <Field label="Tags" value={tags} onChange={(e) => setTags(e.target.value)} />
      <div className="tn-fields">
        <Field label="About, from" type="date" value={start} max={entry.local_date}
          onChange={(e) => { const v = e.target.value; setStart(v); if (v && end < v) setEnd(v) }} />
        <Field label="To" type="date" value={end} min={start} max={entry.local_date} onChange={(e) => setEnd(e.target.value)} />
      </div>
      <p className="tn-foot">Written {dayTitle(entry.local_date)}.</p>
      {moved && <p className={`tn-note${problem ? ' tn-tone-red' : ''}`}>{problem || dateConsequence(entry, start, end)}</p>}
      <div className="tn-actions">
        <Button disabled={busy || !text.trim() || Boolean(problem)} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button kind="plain" disabled={busy} onClick={onClose}>Cancel</Button>
      </div>
      {notice}
    </Sheet>
  )
}

function Entry({ entry, onOpenDay, onEdit, onChanged, notify }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const path = `/api/journal/entries/${encodeURIComponent(entry.id)}`

  async function act(run, done) {
    setBusy(true)
    try { await run(); notify(done); onChanged() } catch (e) { notify(`Failed: ${e.message}`, true) } finally { setBusy(false) }
  }
  const toggleTrevor = () => act(() => send(`/api/journal/entries/${encodeURIComponent(entry.id)}/trevor`, 'PUT', { visible: entry.hidden }),
    entry.hidden ? 'Trevor can read this entry again.' : 'Hidden from Trevor: removed from its search and queries.')
  const remove = () => {
    if (window.confirm(`Delete this entry (${entry.span_label})? This cannot be undone.`)) act(() => send(path, 'DELETE'), 'Deleted.')
  }
  const { covers_start: first, covers_end: last } = entry

  return (
    <Card title={entry.span_label}>
      <div className="tn-badges">{entry.badges.map((b) => <Pill key={b.label} tone={b.tone}>{b.label}</Pill>)}</div>
      {entry.note && <p className="tn-foot">{entry.note}</p>}
      <p className="tn-entry-text">{open || !entry.preview ? entry.text : entry.preview}</p>
      {entry.preview && <Button kind="plain" onClick={() => setOpen((o) => !o)}>{open ? 'Show less' : 'Show more'}</Button>}
      <div className="tn-actions">
        <Button kind="tinted" onClick={() => onOpenDay(first)}>{first === last ? 'Open day' : 'Open first day'}</Button>
        {first !== last && <Button kind="tinted" onClick={() => onOpenDay(last)}>Open last day</Button>}
        {!entry.locked && <Button kind="tinted" onClick={() => onEdit(entry)}>Edit</Button>}
        <Button kind="plain" tone="trevor" disabled={busy} onClick={toggleTrevor}>{entry.hidden ? 'Show to Trevor' : 'Hide from Trevor'}</Button>
        {!entry.locked && <Button kind="danger" disabled={busy} onClick={remove}>Delete</Button>}
      </div>
      {entry.locked && <p className="tn-foot">Locked: unlock its day to edit, re-date or delete it.</p>}
    </Card>
  )
}

/** Every entry: search, filters, edit, delete, plus sync to Trevor and export. */
export default function EntriesPage() {
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [provenance, setProvenance] = useState('')
  const [source, setSource] = useState('')
  const [offset, setOffset] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [openDay, setOpenDay] = useState(null)      // a day opened from an entry, as the full day
  const [editing, setEditing] = useState(null)
  const [notice, notify] = useNotice()

  useEffect(() => { const t = setTimeout(() => { setQuery(q); setOffset(0) }, 300); return () => clearTimeout(t) }, [q])

  const params = new URLSearchParams({ offset })
  if (query) params.set('q', query)
  if (provenance) params.set('provenance', provenance)
  if (source) params.set('source', source)
  const { data, error, reload } = usePolling(`/api/v1/journal/entries?${params}`, 300000)

  async function syncAll() {
    setSyncing(true)
    try {
      const d = await send('/api/journal/sync')
      notify(`Syncing ${d.entries} entries to Trevor in the background.`)
    } catch (e) { notify(`Sync failed: ${e.message}`, true) } finally { setSyncing(false) }
  }

  const filter = (set) => (e) => { set(e.target.value); setOffset(0) }
  const options = (list) => list.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)

  return (
    <JournalScreen error={error}>
      <Card>
        <Field label="Search the text" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="tn-fields">
          <Field label="Written" as="select" value={provenance} onChange={filter(setProvenance)}>{options(data?.provenances || [])}</Field>
          <Field label="Source" as="select" value={source} onChange={filter(setSource)}>{options(data?.sources || [])}</Field>
        </div>
        <div className="tn-actions">
          <Button kind="tinted" tone="trevor" disabled={syncing} onClick={syncAll}>{syncing ? 'Syncing…' : 'Re-sync all to Trevor'}</Button>
          <a className="tn-btn tn-btn-plain" href={apiUrl('/api/journal/export?format=json')}>Export JSON</a>
          <a className="tn-btn tn-btn-plain" href={apiUrl('/api/journal/export?format=md')}>Export Markdown</a>
        </div>
      </Card>

      {!data && !error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
      {data && data.total === 0 && <Card><Empty title="Nothing here">{data.empty_text}</Empty></Card>}
      {(data?.entries || []).map((e) => (
        <Entry key={e.id} entry={e} onChanged={reload} notify={notify} onEdit={setEditing} onOpenDay={(d) => setOpenDay({ date: d })} />
      ))}
      {data && (data.newer_offset != null || data.older_offset != null) && (
        <div className="tn-pager">
          <Button kind="plain" disabled={data.newer_offset == null} onClick={() => setOffset(data.newer_offset)}>← Newer</Button>
          <span className="tn-foot">{data.range_label}</span>
          <Button kind="plain" disabled={data.older_offset == null} onClick={() => setOffset(data.older_offset)}>Older →</Button>
        </div>
      )}

      {openDay && <DaySheet day={openDay} onClose={() => setOpenDay(null)} onChanged={reload} onSaved={() => { notify('Saved.'); reload() }} />}
      {editing && (
        <EditSheet entry={editing} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); notify('Saved. Trevor will re-index it.'); reload() }} />
      )}
      {notice}
    </JournalScreen>
  )
}
