import { useCallback, useEffect, useState } from 'react'
import { Badge } from '../../components/Badge'
import { API_BASE, apiFetch, apiJson } from '../../api'
import { fmtSpan, inputStyle } from './journalUtils'
import { DayModal } from './DayModal'
import { dateChange, dateConsequence, dateProblem } from '../../dayView'

const PAGE = 25
const PROVENANCE = ['', 'contemporaneous', 'retro', 'drafted_from_telemetry']
const SOURCE = ['', 'quick', 'full', 'retro', 'drafted', 'import']
const provVariant = { contemporaneous: 'green', retro: 'yellow', drafted_from_telemetry: 'orange' }

function EntryRow({ entry, onChanged, onOpenDay, showToast }) {
  const [open, setOpen]       = useState(false)
  const [editing, setEditing] = useState(false)
  const [text, setText]       = useState(entry.text)
  const [rating, setRating]   = useState(entry.rating ?? '')
  const [energy, setEnergy]   = useState(entry.energy ?? '')
  const [tags, setTags]       = useState(entry.tags ?? '')
  const first = entry.covers_start || entry.local_date
  const last  = entry.covers_end || first
  const [start, setStart]     = useState(first)
  const [end, setEnd]         = useState(last)
  const [busy, setBusy]       = useState(false)

  async function call(method, body) {
    setBusy(true)
    try {
      const resp = await apiFetch(`/api/journal/entries/${encodeURIComponent(entry.id)}`, {
        method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) { showToast(`Failed: ${data?.detail || data?.error || resp.status}`, 'var(--red)'); return false }
      return true
    } catch (e) { showToast(`Failed: ${e.message}`, 'var(--red)'); return false }
    finally { setBusy(false) }
  }

  async function save() {
    const body = { text, tags, rating: rating === '' ? null : Number(rating), energy: energy === '' ? null : Number(energy),
      ...dateChange(entry, start, end) }
    if (await call('PATCH', body)) { showToast('Saved. Trevor will re-index it.', 'var(--green)'); setEditing(false); onChanged() }
  }
  async function toggleTrevor() {
    const visible = entry.trevor_visible === 0           // currently hidden -> show it again
    setBusy(true)
    try {
      const resp = await apiFetch(`/api/journal/entries/${encodeURIComponent(entry.id)}/trevor`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visible }),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) { showToast(`Failed: ${data?.detail || data?.error || resp.status}`, 'var(--red)'); return }
      showToast(visible ? 'Trevor can read this entry again.' : 'Hidden from Trevor: removed from its search and queries.', 'var(--green)')
      onChanged()
    } catch (e) { showToast(`Failed: ${e.message}`, 'var(--red)') }
    finally { setBusy(false) }
  }
  async function remove() {
    if (!window.confirm(`Delete this entry (${fmtSpan(entry.covers_start, entry.covers_end)})? This cannot be undone.`)) return
    if (await call('DELETE')) { showToast('Deleted.', 'var(--green)'); onChanged() }
  }

  const long = entry.text.length > 280
  return (
    <div className="card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
        <span style={{ fontFamily: 'var(--mono)', fontSize: 13, color: 'var(--text-hi)' }}>{fmtSpan(entry.covers_start || entry.local_date, entry.covers_end)}</span>
        <Badge variant={provVariant[entry.provenance] || 'dim'}>{entry.provenance}</Badge>
        <Badge variant="dim">{entry.source}</Badge>
        {entry.lag_days ? <span className="dim" style={{ fontSize: 11 }}>written {entry.lag_days}d later</span> : null}
        {entry.locked ? <Badge variant="orange">locked</Badge> : null}
        {entry.trevor_visible === 0 ? <Badge variant="orange">hidden from Trevor</Badge> : null}
        {entry.rating != null && <span className="dim" style={{ fontSize: 11 }}>rating {entry.rating}</span>}
        {entry.energy != null && <span className="dim" style={{ fontSize: 11 }}>energy {entry.energy}</span>}
        {entry.mood_self != null && <span className="dim" style={{ fontSize: 11 }}>mood tap {entry.mood_self}</span>}
        {entry.tags && <span className="dim" style={{ fontSize: 11 }}>#{entry.tags}</span>}
      </div>

      {editing ? (
        <>
          <textarea style={{ ...inputStyle, minHeight: 140, resize: 'vertical', lineHeight: 1.5 }} value={text} onChange={e => setText(e.target.value)} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <input style={{ ...inputStyle, maxWidth: 110 }} type="number" min="1" max="10" value={rating} onChange={e => setRating(e.target.value)} placeholder="rating 1-10" />
            <input style={{ ...inputStyle, maxWidth: 110 }} type="number" min="1" max="5" value={energy} onChange={e => setEnergy(e.target.value)} placeholder="energy 1-5" />
            <input style={inputStyle} value={tags} onChange={e => setTags(e.target.value)} placeholder="tags" />
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="dim" style={{ fontSize: 11 }}>About</span>
            <input style={{ ...inputStyle, maxWidth: 150 }} type="date" value={start} max={entry.local_date} aria-label="First day this entry is about"
              onChange={e => { const v = e.target.value; setStart(v); if (v && end < v) setEnd(v) }} />
            <span className="dim" style={{ fontSize: 11 }}>to</span>
            <input style={{ ...inputStyle, maxWidth: 150 }} type="date" value={end} min={start} max={entry.local_date} aria-label="Last day this entry is about"
              onChange={e => setEnd(e.target.value)} />
            <span className="dim" style={{ fontSize: 11 }}>written {entry.local_date}</span>
          </div>
          {(start !== first || end !== last) && (
            <div style={{ fontSize: 11, marginTop: 6, color: dateProblem(entry, start, end) ? 'var(--red)' : 'var(--text)' }}>
              {dateProblem(entry, start, end) || dateConsequence(entry, start, end)}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn btn-primary" disabled={busy || !text.trim() || Boolean(dateProblem(entry, start, end))} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => { setEditing(false); setText(entry.text); setStart(first); setEnd(last) }}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.55, color: 'var(--text)' }}>
            {open || !long ? entry.text : entry.text.slice(0, 280) + '…'}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            {long && <button className="btn btn-ghost" style={{ fontSize: 11 }} onClick={() => setOpen(o => !o)}>{open ? 'Show less' : 'Show more'}</button>}
            <button className="btn btn-ghost" style={{ fontSize: 11 }} onClick={() => onOpenDay(first)}>{first === last ? 'Open day' : 'Open first day'}</button>
            {first !== last && <button className="btn btn-ghost" style={{ fontSize: 11 }} onClick={() => onOpenDay(last)}>Open last day</button>}
            <button className="btn btn-ghost" style={{ fontSize: 11 }} disabled={busy} onClick={toggleTrevor}>
              {entry.trevor_visible === 0 ? 'Show to Trevor' : 'Hide from Trevor'}
            </button>
            {entry.locked
              ? <span className="dim" style={{ fontSize: 11, alignSelf: 'center' }}>Locked: unlock its day to edit, re-date or delete it.</span>
              : <>
                  <button className="btn btn-ghost" style={{ fontSize: 11 }} onClick={() => setEditing(true)}>Edit</button>
                  <button className="btn btn-danger" style={{ fontSize: 11 }} disabled={busy} onClick={remove}>Delete</button>
                </>}
          </div>
        </>
      )}
    </div>
  )
}

/** All entries: search, filter, edit, delete, plus sync-to-Trevor and export. */
export function EntriesTab({ showToast }) {
  const [q, setQ]           = useState('')
  const [debouncedQ, setDQ] = useState('')
  const [provenance, setProvenance] = useState('')
  const [source, setSource] = useState('')
  const [offset, setOffset] = useState(0)
  const [data, setData]     = useState(null)
  const [error, setError]   = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [openDay, setOpenDay] = useState(null)      // a day opened from an entry, as the full card

  useEffect(() => { const t = setTimeout(() => { setDQ(q); setOffset(0) }, 300); return () => clearTimeout(t) }, [q])
  useEffect(() => { setOffset(0) }, [provenance, source])

  const load = useCallback(() => {
    const p = new URLSearchParams({ limit: PAGE, offset })
    if (debouncedQ) p.set('q', debouncedQ)
    if (provenance) p.set('provenance', provenance)
    if (source) p.set('source', source)
    setError(null)
    apiJson(`/api/journal/entries?${p}`).then(setData).catch(e => setError(e.message))
  }, [debouncedQ, provenance, source, offset])
  useEffect(load, [load])

  async function syncAll() {
    setSyncing(true)
    try {
      const resp = await apiFetch('/api/journal/sync', { method: 'POST' })
      const d = await resp.json().catch(() => ({}))
      showToast(resp.ok ? `Syncing ${d.entries} entries to Trevor in the background.` : `Sync failed: ${d?.detail || d?.error || resp.status}`,
        resp.ok ? 'var(--green)' : 'var(--red)')
    } catch (e) { showToast(`Sync failed: ${e.message}`, 'var(--red)') }
    finally { setSyncing(false) }
  }

  const total = data?.total ?? 0
  return (
    <>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <input style={{ ...inputStyle, maxWidth: 260 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Search text…" />
        <select style={{ maxWidth: 190 }} value={provenance} onChange={e => setProvenance(e.target.value)}>
          {PROVENANCE.map(v => <option key={v} value={v}>{v || 'Any provenance'}</option>)}
        </select>
        <select style={{ maxWidth: 130 }} value={source} onChange={e => setSource(e.target.value)}>
          {SOURCE.map(v => <option key={v} value={v}>{v || 'Any source'}</option>)}
        </select>
        <span style={{ flex: 1 }} />
        <button className="btn btn-ghost" disabled={syncing} onClick={syncAll}>{syncing ? 'Syncing…' : 'Re-sync all to Trevor'}</button>
        <a className="btn btn-ghost" href={`${API_BASE}/api/journal/export?format=json`}>Export JSON</a>
        <a className="btn btn-ghost" href={`${API_BASE}/api/journal/export?format=md`}>Export Markdown</a>
      </div>

      {error && <div style={{ color: 'var(--red)', fontSize: 13 }}>Could not load entries: {error}</div>}
      {!data && !error && <div className="dim">Loading…</div>}
      {data && total === 0 && <div className="dim">No entries match.</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {(data?.entries || []).map(e => <EntryRow key={e.id} entry={e} onChanged={load} onOpenDay={d => setOpenDay({ date: d })} showToast={showToast} />)}
      </div>

      <DayModal day={openDay} onClose={() => setOpenDay(null)} onSaved={load} onPhotosChanged={load} showToast={showToast} />

      {total > PAGE && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center', marginTop: 16 }}>
          <button className="btn btn-ghost" disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - PAGE))}>← Newer</button>
          <span className="dim" style={{ fontSize: 12 }}>{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
          <button className="btn btn-ghost" disabled={offset + PAGE >= total} onClick={() => setOffset(o => o + PAGE)}>Older →</button>
        </div>
      )}
    </>
  )
}
