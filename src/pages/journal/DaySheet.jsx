import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../api'
import { useTime } from '../../contexts/TimeContext'
import { dayView, formVisible } from '../../dayView'
import { dayNavKey } from '../../journalNav'
import { Button, Pill, Sheet, Skeleton } from '../../ui'
import DayMap from './DayMap'
import { useNotice } from './Notice'
import { PhotoGallery } from './Photos'
import WriteForm from './WriteForm'
import { dayTitle, send } from './journalUtils'

/**
 * One day in full: what was recorded, a map, its entries and the form to write about it. A day that already has an
 * entry opens without the form ("Write another entry" brings it back), and a past day can be locked against changes.
 * `onPrev` / `onNext` (null at the ends) move to the neighbouring day in the list behind; `position` is {index, total}.
 * The ← → keys do the same, except while typing, in the photo viewer, on the map, or while the form holds unsaved text.
 */
export default function DaySheet({ day, onClose, onSaved, onChanged, onPrev = null, onNext = null, position = null }) {
  const { fmt } = useTime()
  const [loaded, setLoaded] = useState(null)
  const [brief, setBrief] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)        // the write form holds unsaved text, or is drafting or saving
  const [another, setAnother] = useState(false)  // "Write another entry" was pressed on a day that has one
  const [lockBusy, setLockBusy] = useState(false)
  const [notice, notify] = useNotice()
  const date = day.date
  const current = useRef(date)
  current.current = date

  // Answers for a day that is no longer on screen are dropped.
  const load = useCallback(() => {
    apiJson(`/api/v1/journal/days/${date}`)
      .then((d) => { if (d.error) throw new Error(d.error); if (current.current === date) setLoaded(d) })
      .catch((e) => { if (current.current === date) setError(e.message) })
  }, [date])
  const loadBrief = useCallback(() => {   // the interview waits for it; the draft falls back to the day's facts
    apiJson(`/api/journal/days/${date}/brief`)
      .then((b) => { if (current.current === date) setBrief(b.error || !b.text ? null : b) })
      .catch(() => {})
  }, [date])

  useEffect(() => {
    setBrief(null); setError(null); setAnother(false); setBusy(false)
    load(); loadBrief()
  }, [load, loadBrief])

  useEffect(() => {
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
  }, [busy, onPrev, onNext])

  const detail = loaded?.date === date ? loaded : null
  const view = dayView(day, detail)
  const tz = detail?.timezone
  const hhmm = (iso) => (iso ? fmt(iso, { tz, dateless: true }) : '')

  // After hiding, deleting or commenting on a photo: refresh this day and the list behind.
  const photosChanged = () => { load(); loadBrief(); onChanged?.() }

  async function setLocked(lock) {
    setLockBusy(true)
    try {
      await send(`/api/journal/days/${date}/lock`, lock ? 'PUT' : 'DELETE')
      notify(lock ? 'Day locked. Its entries cannot be changed until you unlock it.' : 'Day unlocked.')
      load(); onChanged?.()
    } catch (e) { notify(`Failed: ${e.message}`, true) } finally { setLockBusy(false) }
  }

  const close = () => {
    if (busy && !window.confirm('Close without saving what you wrote?')) return
    onClose()
  }

  return (
    <Sheet wide title={day.title || dayTitle(date)} onClose={close}>
      {(onPrev || onNext) && (
        <div className="tn-daynav">
          <Button kind="tinted" disabled={!onPrev || busy} onClick={() => onPrev?.()} aria-label="Previous day">‹</Button>
          <Button kind="tinted" disabled={!onNext || busy} onClick={() => onNext?.()} aria-label="Next day">›</Button>
          {position?.index >= 0 && <span className="tn-foot">{position.index + 1} of {position.total}</span>}
          {busy && <span className="tn-foot">Save or clear your text to move to another day.</span>}
        </div>
      )}
      {error && <p className="tn-note tn-tone-red">Could not load the day: {error}</p>}
      {!detail && !error && <div className="tn-bars"><Skeleton /><Skeleton width="70%" /></div>}

      {detail && (
        <>
          <div className="tn-daynav">
            {detail.badges.map((b) => <Pill key={b.label} tone={b.tone}>{b.label}</Pill>)}
            <Button kind="tinted" disabled={lockBusy} onClick={() => setLocked(!detail.locked)}>
              {detail.locked ? 'Unlock this day' : 'Lock this day'}
            </Button>
          </div>
          <dl className="tn-facts">
            {detail.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
          </dl>

          {detail.photos.length > 0 && (
            <>
              <h3 className="tn-sub">{detail.photos_title}</h3>
              <PhotoGallery photos={detail.photos} tz={tz} onChanged={photosChanged} />
              {detail.photos_pending_text && <p className="tn-foot">{detail.photos_pending_text}</p>}
            </>
          )}

          <DayMap detail={detail} />

          {detail.visits.length > 0 && (
            <>
              <h3 className="tn-sub">Places</h3>
              <dl className="tn-facts">
                {detail.visits.map((v, i) => (
                  <div key={i}>
                    <dt>{hhmm(v.arrived_at)}{v.departed_at ? ` to ${hhmm(v.departed_at)}` : ''}</dt>
                    <dd>{v.name}{v.duration_label && <span className="tn-cell-note">{v.duration_label}</span>}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {detail.flights.length > 0 && (
            <>
              <h3 className="tn-sub">Flights</h3>
              <dl className="tn-facts">
                {detail.flights.map((f, i) => <div key={i}><dt>{hhmm(f.departed_at)}</dt><dd>{f.route}</dd></div>)}
              </dl>
            </>
          )}
          {detail.spending.length > 0 && (
            <>
              <h3 className="tn-sub">{detail.spending_title}</h3>
              <dl className="tn-facts">
                {detail.spending.map((t, i) => (
                  <div key={i}>
                    <dt>{hhmm(t.at)}</dt>
                    <dd>{t.name} · {t.amount}{t.category && <span className="tn-cell-note">{t.category}</span>}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {detail.entries.length > 0 && (
            <>
              <h3 className="tn-sub">Entries covering this day</h3>
              {detail.entries.map((e) => (
                <div key={e.id} className="tn-item">
                  <div className="tn-badges"><Pill tone={e.badge.tone}>{e.badge.label}</Pill></div>
                  <p className="tn-foot">{e.span_label}{e.note ? ` · ${e.note}` : ''}</p>
                  <p className="tn-entry-text">{e.text}</p>
                </div>
              ))}
              <Link className="tn-link" to="/journal/entries" onClick={close}>Change an entry under Entries</Link>
            </>
          )}

          {view.locked && (
            <p className="tn-note">This day is locked, so nothing can be written about it. Unlock it above to add or change an entry.</p>
          )}
          {!view.locked && view.completed && !another && (
            <div className="tn-actions"><Button kind="tinted" onClick={() => setAnother(true)}>Write another entry about this day</Button></div>
          )}
          {formVisible(view, another) && (
            <>
              <h3 className="tn-sub">{view.completed ? 'Write another entry about this day' : 'Write about this day'}</h3>
              <WriteForm key={date} days={[date]} factsText={brief?.text ?? detail.facts_text} briefs={brief ? [brief] : []}
                onBusyChange={setBusy} onSaved={(r) => { onSaved?.(r); onClose() }} />
            </>
          )}
        </>
      )}
      {notice}
    </Sheet>
  )
}
