import { useEffect, useMemo, useState } from 'react'
import { apiJson } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { dayPosition, neighbourDay } from '../../journalNav'
import { Button, Card, Check, Empty, Field, Icon, Pill, Segmented, Sheet, Skeleton } from '../../ui'
import DaySheet from './DaySheet'
import JournalScreen from './JournalScreen'
import WriteForm from './WriteForm'
import { useNotice } from './Notice'
import { thumbUrl } from './journalUtils'

const PAGE = 60

function DayRow({ day, selected, flash, onToggle, onOpen }) {
  return (
    <div id={`day-${day.date}`} className={`tn-pick${selected ? ' tn-pick-on' : ''}${flash ? ' tn-flash' : ''}`}>
      <label>
        <input type="checkbox" checked={selected} disabled={day.locked} onChange={onToggle} aria-label={`Select ${day.title}`} />
      </label>
      <button type="button" className="tn-row" onClick={onOpen}>
        <span className="tn-row-main">
          <span className="tn-row-title">{day.title}</span>
          <span className="tn-row-sub">{day.place}</span>
          {day.facts.length > 0 && <span className="tn-row-sub">{day.facts.join(' · ')}</span>}
          {day.photo_ids.length > 0 && (
            <span className="tn-thumbs">
              {day.photo_ids.map((id) => <img key={id} src={thumbUrl(id)} alt="" loading="lazy" />)}
              {day.photos_more > 0 && <small>+{day.photos_more}</small>}
            </span>
          )}
          {day.badges.length > 0 && (
            <span className="tn-badges">{day.badges.map((b) => <Pill key={b.label} tone={b.tone}>{b.label}</Pill>)}</span>
          )}
          {day.weak_text && <span className="tn-row-sub">{day.weak_text}</span>}
        </span>
        <Icon name="chevron" size={16} className="tn-chevron" />
      </button>
    </div>
  )
}

/** Days still missing an entry that counts (or every day), newest first, with one entry for several days at once. */
export default function DaysPage() {
  const [mode, setMode] = useState('gaps')
  const { data, error, reload } = usePolling(`/api/v1/journal/days?mode=${mode}`, 300000)
  const [withPhotos, setWithPhotos] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [open, setOpen] = useState(null)
  const [multi, setMulti] = useState(false)
  const [multiBusy, setMultiBusy] = useState(false)
  const [briefs, setBriefs] = useState([])     // day briefs for the multi-day write, loaded when it opens
  const [limit, setLimit] = useState(PAGE)
  const [flash, setFlash] = useState(null)     // the day just jumped to
  const [notice, notify] = useNotice()

  const fresh = data?.mode === mode ? data : null
  const shown = useMemo(() => (fresh?.days || []).filter((d) => !withPhotos || d.photos_total > 0), [fresh, withPhotos])
  useEffect(() => { setSelected(new Set()); setLimit(PAGE) }, [mode])

  useEffect(() => {
    if (!flash) return undefined
    document.getElementById(`day-${flash}`)?.scrollIntoView({ block: 'center' })
    const id = setTimeout(() => setFlash(null), 2000)
    return () => clearTimeout(id)
  }, [flash])

  const reveal = (date) => {
    const index = shown.findIndex((d) => d.date === date)
    if (index >= limit) setLimit(index + PAGE)
  }

  /** Scroll to the day, or the nearest listed one (the list can be filtered). */
  function jumpTo(date) {
    if (!date || !shown.length) return
    const t = Date.parse(date)
    const best = shown.reduce((a, b) => (Math.abs(Date.parse(b.date) - t) < Math.abs(Date.parse(a.date) - t) ? b : a))
    if (best.date !== date) notify(`No card for ${date} in this view; showing ${best.title}.`)
    reveal(best.date)
    setFlash(best.date)
  }

  /** Open a neighbouring day in the sheet, and keep its row in view behind it (so closing leaves you there). */
  function moveTo(d) {
    if (!d) return
    reveal(d.date)
    setOpen(d)
    document.getElementById(`day-${d.date}`)?.scrollIntoView({ block: 'center' })
  }

  const chosen = (fresh?.days || []).filter((d) => selected.has(d.date)).sort((a, b) => (a.date < b.date ? -1 : 1))
  const toggle = (date) => setSelected((prev) => {
    const next = new Set(prev)
    if (next.has(date)) next.delete(date)
    else next.add(date)
    return next
  })

  function openMulti() {
    setBriefs([]); setMulti(true)
    Promise.all(chosen.map((d) => apiJson(`/api/journal/days/${d.date}/brief`)))
      .then((got) => setBriefs(got.some((b) => b.error || !b.text) ? [] : got))
      .catch(() => setBriefs([]))
  }

  const closeMulti = () => {
    if (multiBusy && !window.confirm('Close without saving what you wrote?')) return
    setMulti(false); setMultiBusy(false)
  }

  function saved(result) {
    notify(result?.duplicate ? 'Already saved.' : 'Saved.')
    setSelected(new Set()); setMulti(false); setMultiBusy(false); reload()
  }

  const months = shown.slice(0, limit).reduce((found, d) => {
    if (found.at(-1)?.month === d.month) found.at(-1).days.push(d)
    else found.push({ month: d.month, days: [d] })
    return found
  }, [])

  const modes = data?.modes || []
  return (
    <JournalScreen error={error}>
      {modes.length > 0 && (
        <Card>
          <Segmented label="Which days" options={modes.map((m) => m.label)} value={modes.find((m) => m.key === mode).label}
            onChange={(label) => setMode(modes.find((m) => m.label === label).key)} />
          <div className="tn-toolbar">
            <Field label="Jump to" type="date" onChange={(e) => jumpTo(e.target.value)}
              min={shown.length ? shown.at(-1).date : undefined} max={shown.length ? shown[0].date : undefined} />
            <Check label="With photos" checked={withPhotos} onChange={setWithPhotos} />
          </div>
          {fresh && <p className="tn-foot">{fresh.count_label}{withPhotos ? `, ${shown.length} with photos` : ''}</p>}
          {fresh?.rule && <p className="tn-foot">{fresh.rule}</p>}
        </Card>
      )}

      {!fresh && !error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
      {fresh && fresh.days.length === 0 && <Card><Empty title="All written">{fresh.empty_text}</Empty></Card>}
      {fresh && fresh.days.length > 0 && shown.length === 0 && <Card><p className="tn-foot">No days with photos in this view yet.</p></Card>}

      {months.map((m) => (
        <Card key={m.month} title={m.month}>
          <div className="tn-rows tn-wrap">
            {m.days.map((d) => (
              <DayRow key={d.date} day={d} selected={selected.has(d.date)} flash={flash === d.date}
                onToggle={() => toggle(d.date)} onOpen={() => setOpen(d)} />
            ))}
          </div>
        </Card>
      ))}
      {shown.length > limit && (
        <Button kind="tinted" onClick={() => setLimit(limit + PAGE)}>Show more days ({shown.length - limit} left)</Button>
      )}

      {notice}
      {!notice && selected.size > 0 && !multi && !open && (
        <div className="tn-bar-fixed">
          <span>{selected.size} selected</span>
          <span>
            <Button kind="plain" onClick={() => setSelected(new Set())}>Clear</Button>
            <Button onClick={openMulti}>Write one entry</Button>
          </span>
        </div>
      )}

      {open && (
        <DaySheet day={open} onClose={() => setOpen(null)} onSaved={saved} onChanged={reload}
          position={dayPosition(shown, open.date)}
          onPrev={neighbourDay(shown, open.date, -1) ? () => moveTo(neighbourDay(shown, open.date, -1)) : null}
          onNext={neighbourDay(shown, open.date, 1) ? () => moveTo(neighbourDay(shown, open.date, 1)) : null} />
      )}

      {multi && chosen.length > 0 && (
        <Sheet wide title={`Write about ${chosen.length} day${chosen.length === 1 ? '' : 's'}`} onClose={closeMulti}>
          <WriteForm days={chosen.map((d) => d.date)} briefs={briefs} onSaved={saved} onBusyChange={setMultiBusy}
            factsText={briefs.length ? briefs.map((b) => b.text).join('\n\n=====\n\n') : chosen.map((d) => d.facts_text).join('\n\n')} />
        </Sheet>
      )}
    </JournalScreen>
  )
}
