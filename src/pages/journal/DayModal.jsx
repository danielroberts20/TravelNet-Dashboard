import { useCallback, useEffect, useState } from 'react'
import { Modal } from '../../components/Modal'
import { Badge } from '../../components/Badge'
import { apiFetch, apiJson } from '../../api'
import { useTime } from '../../contexts/TimeContext'
import { DayMap } from './DayMap'
import { PhotoGallery } from './PhotoGallery'
import { WriteForm } from './WriteForm'
import { factsText, fmtDay, fmtSpan, moneyBoth, placeLine, spendText, weatherText } from './journalUtils'
import { dayNavKey } from '../../journalNav'
import { dayView, formVisible } from '../../dayView'

function Stat({ label, value }) {
  if (value == null || value === '') return null
  return (
    <div style={{ minWidth: 90 }}>
      <div className="dim" style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</div>
      <div style={{ fontFamily: 'var(--mono)', fontSize: 14, color: 'var(--text-hi)' }}>{value}</div>
    </div>
  )
}

function Section({ title, children }) {
  return (
    <div style={{ marginTop: 14 }}>
      <div className="dim" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  )
}


/**
 * Enlarged day card: the day's data, a map, and the form to write about it. A day that already has an entry opens as
 * the full card without the form ("Write another entry" brings it back), and a past day can be locked against changes.
 * `onPrev` / `onNext` (null at the ends) move to the neighbouring day in the list on screen; `position` is
 * {index, total} for the counter. The ← → keys do the same, except while typing, in the photo lightbox, on the map,
 * or while the write form holds unsaved text (so nothing is lost).
 */
export function DayModal({ day, onClose, onSaved, onPhotosChanged, showToast, onPrev = null, onNext = null, position = null }) {
  // Times within the day, in the trip time mode; "local" is the day's own zone.
  const { fmt } = useTime()
  const hhmm = (iso, zone) => (iso ? fmt(iso, { tz: zone, dateless: true }) : '')
  const [detail, setDetail] = useState(null)
  const [brief,  setBrief]  = useState(null)
  const [error,  setError]  = useState(null)
  const [busy,   setBusy]   = useState(false)       // the write form holds unsaved text, or is drafting/saving
  const [another, setAnother] = useState(false)     // "Write another entry" was pressed on a completed day
  const [lockBusy, setLockBusy] = useState(false)

  const loadDetail = useCallback(() => {
    if (!day) return
    apiJson(`/api/journal/days/${day.date}`).then(setDetail).catch(e => setError(e.message))
  }, [day?.date])   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!day) return
    setDetail(null); setBrief(null); setError(null); setAnother(false)
    loadDetail()
    apiJson(`/api/journal/days/${day.date}/brief`).then(setBrief).catch(() => setBrief(null))   // interview falls back if this fails
  }, [day?.date])   // eslint-disable-line react-hooks/exhaustive-deps

  // ← → move between days. Registered in the bubble phase on the window, so the photo lightbox (capture phase,
  // stops propagation) keeps its own arrows.
  useEffect(() => {
    if (!day) return undefined
    const handler = (e) => {
      const action = dayNavKey(e)
      if (!action || busy) return
      const go = action === 'prev' ? onPrev : onNext
      if (!go) return
      e.preventDefault()
      go()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [day, busy, onPrev, onNext])

  // After hiding or deleting a photo: refresh this day's gallery and the card strip behind the modal.
  function photosChanged() { loadDetail(); apiJson(`/api/journal/days/${day.date}/brief`).then(setBrief).catch(() => {}); onPhotosChanged?.() }

  async function setLocked(lock) {
    setLockBusy(true)
    try {
      const resp = await apiFetch(`/api/journal/days/${day.date}/lock`, { method: lock ? 'PUT' : 'DELETE' })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) { showToast(`Failed: ${data?.detail || data?.error || resp.status}`, 'var(--red)'); return }
      showToast(lock ? 'Day locked. Its entries cannot be changed until you unlock it.' : 'Day unlocked.', 'var(--green)')
      loadDetail(); onPhotosChanged?.()
    } catch (e) { showToast(`Failed: ${e.message}`, 'var(--red)') }
    finally { setLockBusy(false) }
  }

  if (!day) return null
  const view = dayView(day, detail)
  const s = detail?.summary ?? day
  const tz = s.timezone
  const w = weatherText(s.weathercode)

  return (
    <Modal open onClose={onClose} title={fmtDay(day.date)} width="860px">
      {(onPrev || onNext || position) && (
        <div className="day-nav" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: -8, marginBottom: 12 }}>
          <button type="button" className="btn btn-sm" disabled={!onPrev || busy} onClick={() => onPrev?.()}
            aria-label="Previous day" title={busy ? 'Save or clear your text to move to another day' : 'Previous day (←)'}>‹</button>
          <button type="button" className="btn btn-sm" disabled={!onNext || busy} onClick={() => onNext?.()}
            aria-label="Next day" title={busy ? 'Save or clear your text to move to another day' : 'Next day (→)'}>›</button>
          {position && position.index >= 0 && (
            <span className="dim" style={{ fontSize: 12 }}>{position.index + 1} of {position.total}</span>
          )}
          <span className="dim" style={{ fontSize: 11, marginLeft: 'auto' }}>
            {busy ? 'Save or clear your text to move to another day' : '← → for the previous or next day'}
          </span>
        </div>
      )}
      {error && <div style={{ color: 'var(--red)', fontSize: 12 }}>Could not load the day: {error}</div>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        {view.locked ? <Badge variant="orange">locked</Badge> : null}
        {view.completed ? <Badge variant="green">{view.locked ? 'entries cannot be changed' : 'has an entry'}</Badge> : null}
        <button type="button" className="btn btn-sm" style={{ marginLeft: 'auto' }} disabled={lockBusy || !view.loaded}
          onClick={() => setLocked(!view.locked)}
          title={view.locked ? 'Allow entries for this day to be edited, re-dated or deleted again' : 'Stop entries for this day being edited, re-dated or deleted, and stop new ones covering it'}>
          {view.locked ? 'Unlock this day' : 'Lock this day'}
        </button>
      </div>
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 12 }}>
        <Stat label="Where" value={placeLine(s) || null} />
        <Stat label="Steps" value={s.steps?.toLocaleString('en-GB')} />
        <Stat label="Distance" value={s.distance_km != null ? `${s.distance_km.toFixed(1)} km` : null} />
        <Stat label="Spend" value={spendText(detail?.spend ?? s.spend)} />
        <Stat label="Photos" value={s.photo_count || null} />
        <Stat label="Weather" value={s.temp_max_c != null ? `${Math.round(s.temp_max_c)}°C${w ? ` · ${w}` : ''}` : w} />
        <Stat label="Sleep" value={s.sleep_hours != null ? `${s.sleep_hours.toFixed(1)} h` : null} />
        {s.was_in_transit ? <Badge variant="yellow">travelling</Badge> : null}
      </div>

      {detail && detail.photos.length > 0 && (
        <Section title={`Photos (${detail.photos.filter(p => p.has_file).length})`}>
          <PhotoGallery photos={detail.photos} tz={tz} onChanged={photosChanged} showToast={showToast} />
        </Section>
      )}

      {detail ? <DayMap detail={detail} timeZone={tz} /> : !error && <div className="dim" style={{ fontSize: 12 }}>Loading the day…</div>}

      {detail && (
        <>
          {detail.visits.length > 0 && (
            <Section title="Places">
              {detail.visits.map((v, i) => (
                <div key={i} style={{ fontSize: 12, color: 'var(--text)' }}>
                  {hhmm(v.arrived_at, tz)}{v.departed_at ? `–${hhmm(v.departed_at, tz)}` : ''} · {v.label || v.locality || v.city || 'Unlabelled place'}
                  {v.duration_mins ? <span className="dim"> · {v.duration_mins} min</span> : null}
                </div>
              ))}
            </Section>
          )}
          {detail.flights.length > 0 && (
            <Section title="Flights">
              {detail.flights.map((f, i) => (
                <div key={i} style={{ fontSize: 12 }}>{f.origin_city || f.origin_iata} → {f.destination_city || f.destination_iata} · {hhmm(f.departed_at, tz)}</div>
              ))}
            </Section>
          )}
          {detail.transactions.length > 0 && (
            <Section title={`Spending${detail.transactions.length >= 40 ? ' (first 40)' : ''}`}>
              {detail.transactions.map((t, i) => (
                <div key={i} style={{ fontSize: 12, display: 'flex', gap: 8 }}>
                  <span className="dim" style={{ minWidth: 44 }}>{hhmm(t.timestamp, tz)}</span>
                  <span style={{ flex: 1 }}>{t.merchant || t.description || 'Unknown'}{t.category ? <span className="dim"> · {t.category}</span> : null}</span>
                  <span style={{ fontFamily: 'var(--mono)' }}>{moneyBoth(Math.abs(t.amount), t.currency, Math.abs(t.amount_gbp))}</span>
                </div>
              ))}
            </Section>
          )}
          {detail.entries.length > 0 && (
            <Section title="Entries covering this day">
              {detail.entries.map(e => (
                <div key={e.id} style={{ fontSize: 12, marginBottom: 6, padding: '6px 8px', background: 'var(--bg)', borderRadius: 4 }}>
                  <Badge variant={e.provenance === 'contemporaneous' ? 'green' : 'yellow'}>{e.provenance}</Badge>{' '}
                  <span className="dim">{fmtSpan(e.covers_start, e.covers_end)}{e.lag_days ? ` · written ${e.lag_days} days later` : ''}</span>
                  <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{e.text}</div>
                </div>
              ))}
            </Section>
          )}
        </>
      )}

      {view.loaded && view.locked && (
        <div className="dim" style={{ fontSize: 12, marginTop: 14 }}>
          This day is locked, so nothing can be written about it. Unlock it above to add or change an entry.
        </div>
      )}
      {view.loaded && !view.locked && view.completed && !another && (
        <div style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-ghost" onClick={() => setAnother(true)}>Write another entry about this day</button>
          <span className="dim" style={{ fontSize: 11, marginLeft: 10 }}>To change an entry, use the Entries tab.</span>
        </div>
      )}
      {formVisible(view, another) && (
        <Section title={view.completed ? 'Write another entry about this day' : 'Write about this day'}>
          <WriteForm key={day.date} days={[day.date]} factsText={brief?.text ?? factsText(s, detail)} briefs={brief ? [brief] : []} showToast={showToast}
            onBusyChange={setBusy} onSaved={(r) => { onSaved?.(r); onClose() }} />
        </Section>
      )}
    </Modal>
  )
}
