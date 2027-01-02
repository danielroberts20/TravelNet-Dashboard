import { useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiFetch } from '../../api'
import TravelMap from '../../components/map/TravelMap'
import { usePolling } from '../../hooks/usePolling'
import { dayLabel } from '../../time'
import { CHOICES, MIXABLE, answerProblem, confirmed, duration, fitPoints, keepable, keyOf, km, mapLines, modeOf, modeText, sourceText,
         timeText, totals } from '../../travelLog'
import { Button, Card, Check, Field, Pill, Sheet, Skeleton } from '../../ui'

/** One day's journeys on a map, each with its mode, times and distance, and a way to say what it really was. */
export default function TravelLog() {
  const [params, setParams] = useSearchParams()
  const date = params.get('date')
  const path = date ? `/api/location/journeys?date=${encodeURIComponent(date)}` : '/api/location/journeys'
  const page = usePolling(path, 300000)
  const day = page.data
  const [picked, setPicked] = useState(null)
  const [editing, setEditing] = useState(null)
  const [notice, setNotice] = useState(null)        // { text, warn, undo }

  const [keeping, setKeeping] = useState(null)      // the key of the guess being saved

  const rows = useRef({})                          // each journey's row, by key

  const lines = useMemo(() => (day ? mapLines(day, picked) : []), [day, picked])
  const fitTo = useMemo(() => (day ? fitPoints(day, picked) : []), [day, picked])

  // A line picked on the map brings its journey into view beside or under the map.
  const pickFromMap = (key) => {
    setPicked(key)
    rows.current[key]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  const answered = day?.journeys?.filter(confirmed).length
  const unfinished = day?.unfinished

  const go = (to) => {
    setPicked(null)
    setNotice(null)
    setParams(to ? { date: to } : {}, { replace: true })
  }

  async function undo(actionId) {
    try {
      const resp = await apiFetch(`/api/review-queue/actions/${actionId}/undo`, { method: 'POST' })
      if (!resp.ok) throw new Error((await resp.json()).detail || 'it did not go through')
      setNotice({ text: 'Undone.' })
      page.reload()
    } catch (e) {
      setNotice({ text: `Could not undo: ${e.message}`, warn: true })
    }
  }

  async function keep(journey) {
    setKeeping(keyOf(journey))
    setNotice(null)
    try {
      saved(await sendLabel(journey, journey.mode))
    } catch (e) {
      setNotice({ text: `Could not save: ${e.message}`, warn: true })
    }
    setKeeping(null)
  }

  function saved(actionId) {
    setEditing(null)
    setNotice({ text: 'Saved.', undo: actionId })
    page.reload()
  }

  // The previous answer stays on screen while another day loads; a date that fails shows only the error.
  const stale = day && date && day.date !== date

  return (
    <Card title="Travel log">
      {page.error && <p className="tn-foot tn-tone-red" role="alert">Could not load the travel log: {page.error}</p>}
      {!day && !page.error && <><Skeleton /><Skeleton width="70%" /></>}
      {day && !day.date && <p className="tn-foot">No journeys recorded yet.</p>}
      {day?.date && (
        <>
          <div className="tn-actions tn-stepper">
            <Button kind="tinted" disabled={!day.previous} onClick={() => go(day.previous)}>Earlier</Button>
            <Field label="Day" type="date" value={date || day.date} onChange={(e) => e.target.value && go(e.target.value)} />
            <Button kind="tinted" disabled={!day.next} onClick={() => go(day.next)}>Later</Button>
          </div>
          {unfinished?.length > 0 && (
            <Field label="Days left to confirm" as="select" value={unfinished.some((d) => d.date === day.date) ? day.date : ''}
              onChange={(e) => e.target.value && go(e.target.value)}>
              <option value="">{unfinished.length} day{unfinished.length === 1 ? '' : 's'} left</option>
              {unfinished.map((d) => <option key={d.date} value={d.date}>{dayLabel(d.date)} · {d.left} left</option>)}
            </Field>
          )}
          {unfinished?.length === 0 && <p className="tn-foot">Every day is complete.</p>}
          {stale && !page.error && <Skeleton />}
          {!stale && (
            <>
              <h3 className="tn-headline">
                {dayLabel(day.date)}{' '}
                {day.journeys.length > 0 && (answered === day.journeys.length
                  ? <Pill tone="green">Complete</Pill>
                  : <Pill tone="gray">{answered} of {day.journeys.length} confirmed</Pill>)}
              </h3>
              <div className={fitTo.length > 1 ? 'tn-mapsplit' : undefined}>
                {fitTo.length > 1 && (
                  <div className="tn-mapsplit-map">
                    <TravelMap lines={lines} fitTo={fitTo} fitKey={`${day.date}|${picked}`} maxFitZoom={15}
                      height="var(--tn-mapsplit-map-h)" onLineClick={pickFromMap} />
                  </div>
                )}
                <div className="tn-mapsplit-list">
                {day.journeys.length === 0 && <p className="tn-foot">No journeys found on this day.</p>}
                {day.journeys.length > 0 && (
                  <p className="tn-foot">
                    {totals(day.journeys).map((t) => `${modeOf(t.mode).label} ${km(t.distance_m)}`).join(' · ')}
                  </p>
                )}
                <div className="tn-rows tn-wrap">
                  {day.journeys.map((j) => (
                    <div className="tn-row" key={keyOf(j)} ref={(el) => { rows.current[keyOf(j)] = el }}>
                      <button type="button" className="tn-row-pick" aria-pressed={picked === keyOf(j)}
                        onClick={() => setPicked(picked === keyOf(j) ? null : keyOf(j))}>
                        <span className="tn-row-title">
                          <i className="tn-swatch" style={{ background: modeOf(j.mode).color }} aria-hidden="true" />
                          {timeText(j)}
                        </span>
                        <span className="tn-row-sub">
                          {[km(j.distance_m), duration(j.duration_mins),
                            j.from && j.to ? (j.from === j.to ? `around ${j.from}` : `${j.from} to ${j.to}`) : j.from || j.to]
                            .filter(Boolean).join(' · ')}
                        </span>
                        <span className="tn-row-sub">
                          <Pill tone={modeOf(j.mode).tone}>{modeText(j)}</Pill> {sourceText(j)}
                        </span>
                      </button>
                      {keepable(j) && (
                        <Button kind="plain" disabled={!!keeping} onClick={() => keep(j)}
                          aria-label={`Keep ${modeText(j)} at ${j.start}`}>
                          {keeping === keyOf(j) ? 'Saving…' : 'Keep'}
                        </Button>
                      )}
                      {j.correctable && (
                        <Button kind="plain" onClick={() => setEditing(j)}
                          aria-label={`Change how you travelled at ${j.start}`}>
                          {j.source === 'label' ? 'Change' : 'Label'}
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
                </div>
              </div>
            </>
          )}
        </>
      )}
      {notice && (
        <p className={`tn-foot${notice.warn ? ' tn-tone-red' : ''}`} role="status">
          {notice.text} {notice.undo && <Button kind="plain" onClick={() => undo(notice.undo)}>Undo</Button>}
        </p>
      )}
      {editing && <ModeSheet journey={editing} onClose={() => setEditing(null)} onSaved={saved} />}
    </Card>
  )
}

/** Saves the owner's answer for a journey and returns the action to undo it by. */
async function sendLabel(journey, mode, modes) {
  const resp = await apiFetch('/api/location/journeys/label', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ start_ts: journey.start_ts, end_ts: journey.end_ts, mode,
                           ...(mode === 'mixed' ? { modes } : {}) }),
  })
  const d = await resp.json()
  if (!resp.ok) throw new Error(d.detail || d.error || 'it did not save')
  return d.action_id
}

function ModeSheet({ journey, onClose, onSaved }) {
  const [mode, setMode] = useState(journey.source === 'label' ? journey.mode : null)
  const [modes, setModes] = useState(journey.modes || [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const problem = answerProblem(mode, modes)

  async function save() {
    setSaving(true)
    setError(null)
    try {
      onSaved(await sendLabel(journey, mode, modes))
    } catch (e) {
      setError(e.message)
      setSaving(false)
    }
  }

  return (
    <Sheet title="How did you travel?" onClose={onClose}>
      <p className="tn-foot">{timeText(journey)} · {km(journey.distance_m)} · {duration(journey.duration_mins)}</p>
      <div className="tn-chips tn-wrap-chips" role="group" aria-label="How you travelled">
        {CHOICES.map((c) => (
          <button key={c} type="button" aria-pressed={mode === c} onClick={() => setMode(c)}>{modeOf(c).label}</button>
        ))}
      </div>
      {mode === 'mixed' && (
        <div>
          {MIXABLE.map((m) => (
            <Check key={m} label={modeOf(m).label} checked={modes.includes(m)}
              onChange={(on) => setModes((all) => (on ? [...all, m] : all.filter((x) => x !== m)))} />
          ))}
        </div>
      )}
      {error && <p className="tn-foot tn-tone-red" role="alert">Could not save: {error}</p>}
      <div className="tn-actions">
        <Button disabled={!!problem || saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</Button>
        {problem && <span className="tn-foot">{problem}</span>}
      </div>
    </Sheet>
  )
}
