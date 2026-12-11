import { useCallback, useEffect, useMemo, useState } from 'react'
import { Modal } from '../../components/Modal'
import { Badge } from '../../components/Badge'
import { apiJson } from '../../api'
import { DayModal } from './DayModal'
import { WriteForm } from './WriteForm'
import { factsText, fmtDay, placeLine, spendText, weatherText } from './journalUtils'
import { thumbUrl } from './PhotoGallery'
import { dayPosition, neighbourDay } from '../../journalNav'

function DayCard({ day, selected, flash, onToggle, onOpen }) {
  const w = weatherText(day.weathercode)
  const weak = day.entries.length > 0 && !day.counted
  return (
    <div className="card" id={`day-${day.date}`} onClick={onOpen} style={{
      cursor: 'pointer', padding: 14, borderColor: selected || flash ? 'var(--accent)' : undefined,
      boxShadow: flash ? '0 0 0 2px var(--accent)' : undefined, transition: 'box-shadow .3s',
      background: selected ? 'var(--accent-lo)' : undefined,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div>
          <div style={{ fontFamily: 'var(--mono)', fontSize: 13, color: 'var(--text-hi)' }}>{fmtDay(day.date, false)}</div>
          <div className="dim" style={{ fontSize: 12, marginTop: 2 }}>{placeLine(day) || 'No location summary yet'}</div>
        </div>
        <input type="checkbox" checked={selected} style={{ width: 16, height: 16, marginTop: 2 }}
          onClick={e => e.stopPropagation()} onChange={onToggle} aria-label={`Select ${day.date}`} />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: 10, fontSize: 12, color: 'var(--text)' }}>
        {day.steps != null && <span>{day.steps.toLocaleString('en-GB')} steps</span>}
        {day.distance_km != null && <span>{day.distance_km.toFixed(1)} km</span>}
        {spendText(day.spend) && <span>{spendText(day.spend)}</span>}
        {day.photo_count ? <span>{day.photo_count} photos</span> : null}
        {day.temp_max_c != null && <span>{Math.round(day.temp_max_c)}°C{w ? ` ${w}` : ''}</span>}
        {day.sleep_hours != null && <span>{day.sleep_hours.toFixed(1)} h sleep</span>}
      </div>
      {day.photos?.length > 0 && (
        <div style={{ display: 'flex', gap: 4, marginTop: 10, alignItems: 'center' }}>
          {day.photos.map(id => (
            <img key={id} src={thumbUrl(id)} alt="" loading="lazy"
              style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 4, border: '1px solid var(--border)' }} />
          ))}
          {day.photos_total > day.photos.length && <span className="dim" style={{ fontSize: 11 }}>+{day.photos_total - day.photos.length}</span>}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
        {day.was_in_transit ? <Badge variant="yellow">travelling</Badge> : null}
        {day.counted && <Badge variant="green">written</Badge>}
        {weak && <Badge variant="orange">weak entry</Badge>}
        {day.locked && <Badge variant="orange">locked</Badge>}
        {day.avg_valence != null && <Badge variant="blue">mood {day.avg_valence.toFixed(2)}</Badge>}
      </div>
      {weak && <div className="dim" style={{ fontSize: 11, marginTop: 8 }}>
        {day.entries[0].snippet.slice(0, 90)}{day.entries[0].snippet.length > 90 ? '…' : ''}
      </div>}
    </div>
  )
}

/** Cards for days still missing a (counting) entry, with multi-select to write one entry across several days. */
export function DaysTab({ showToast }) {
  const [mode,     setMode]     = useState('gaps')
  const [days,     setDays]     = useState(null)
  const [error,    setError]    = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [open,     setOpen]     = useState(null)
  const [multi,    setMulti]    = useState(false)
  const [briefs,   setBriefs]   = useState([])     // day briefs for the multi-day write, loaded when it opens
  const [withPhotos, setWithPhotos] = useState(false)   // only days that have stored photos
  const [flash,    setFlash]    = useState(null)      // card just jumped to

  const load = useCallback(() => {
    setDays(null); setError(null)
    apiJson(`/api/journal/days?mode=${mode}`).then(d => setDays(d.days)).catch(e => setError(e.message))
  }, [mode])
  useEffect(load, [load])
  useEffect(() => { setSelected(new Set()) }, [mode])

  const shown = useMemo(() => withPhotos ? (days || []).filter(d => d.photos_total > 0) : (days || []), [days, withPhotos])

  /** Open a neighbouring day in the modal, and keep its card in view behind it (so closing leaves you there). */
  function moveTo(d) {
    if (!d) return
    setOpen(d)
    document.getElementById(`day-${d.date}`)?.scrollIntoView({ block: 'center' })
  }

  /** Scroll to the card for a date, or the nearest listed one (the list can be filtered). */
  function jumpTo(date) {
    if (!date || !shown.length) return
    const t = Date.parse(date)
    const best = shown.reduce((a, b) => Math.abs(Date.parse(b.date) - t) < Math.abs(Date.parse(a.date) - t) ? b : a)
    if (best.date !== date) showToast(`No card for ${date} in this view; showing ${best.date}.`, 'var(--yellow)')
    document.getElementById(`day-${best.date}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setFlash(best.date); setTimeout(() => setFlash(null), 1800)
  }

  const chosen = useMemo(() => (days || []).filter(d => selected.has(d.date)).map(d => d.date).sort(), [days, selected])
  const toggle = (date) => setSelected(prev => { const n = new Set(prev); n.has(date) ? n.delete(date) : n.add(date); return n })

  function saved() { setSelected(new Set()); setMulti(false); load() }

  function openMulti() {
    setBriefs([]); setMulti(true)
    Promise.all(chosen.map(d => apiJson(`/api/journal/days/${d}/brief`))).then(setBriefs).catch(() => setBriefs([]))
  }

  const multiFacts = useMemo(() =>
    (days || []).filter(d => selected.has(d.date)).sort((a, b) => a.date < b.date ? -1 : 1)
      .map(d => factsText(d)).join('\n\n'), [days, selected])

  return (
    <>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
        <button className={`btn ${mode === 'gaps' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMode('gaps')}>Missing entries</button>
        <button className={`btn ${mode === 'all' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMode('all')}>Every day</button>
        <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={withPhotos} onChange={e => setWithPhotos(e.target.checked)} /> With photos
        </label>
        <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
          Jump to <input type="date" onChange={e => jumpTo(e.target.value)}
            min={shown.length ? shown[shown.length - 1].date : undefined} max={shown.length ? shown[0].date : undefined}
            style={{ background: 'var(--bg)', color: 'var(--text-hi)', border: '1px solid var(--border2)', borderRadius: 4, padding: '2px 6px' }} />
        </label>
        <span className="dim" style={{ fontSize: 12 }}>
          {days ? `${shown.length} day${shown.length === 1 ? '' : 's'}` : ''}
          {mode === 'gaps' ? ' · a day counts once an entry covers it (single-day retro entries only if written within 3 days)' : ''}
        </span>
      </div>

      {selected.size > 0 && (
        <div style={{ position: 'sticky', top: 0, zIndex: 5, display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12,
          padding: '8px 12px', background: 'var(--surface)', border: '1px solid var(--accent)', borderRadius: 6 }}>
          <span style={{ fontSize: 12 }}>{selected.size} selected</span>
          <button className="btn btn-primary" onClick={openMulti}>Write one entry for these days</button>
          <button className="btn btn-ghost" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      {error && <div style={{ color: 'var(--red)', fontSize: 13 }}>Could not load days: {error}</div>}
      {!days && !error && <div className="dim">Loading…</div>}
      {days && days.length === 0 && <div className="dim">Nothing missing. Every day has an entry that counts.</div>}
      {days && days.length > 0 && shown.length === 0 && <div className="dim">No days with photos in this view yet.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: 12 }}>
        {shown.map(d => (
          <DayCard key={d.date} day={d} selected={selected.has(d.date)} flash={flash === d.date}
            onToggle={() => toggle(d.date)} onOpen={() => setOpen(d)} />
        ))}
      </div>

      <DayModal day={open} onClose={() => setOpen(null)} onSaved={load} onPhotosChanged={load} showToast={showToast}
        position={open ? dayPosition(shown, open.date) : null}
        onPrev={open && neighbourDay(shown, open.date, -1) ? () => moveTo(neighbourDay(shown, open.date, -1)) : null}
        onNext={open && neighbourDay(shown, open.date, 1) ? () => moveTo(neighbourDay(shown, open.date, 1)) : null} />

      <Modal open={multi} onClose={() => setMulti(false)} title={`Write about ${chosen.length} days`} width="720px">
        {multi && <WriteForm days={chosen} factsText={briefs.length ? briefs.map(b => b.text).join('\n\n=====\n\n') : multiFacts}
          briefs={briefs} showToast={showToast} onSaved={saved} />}
      </Modal>
    </>
  )
}
