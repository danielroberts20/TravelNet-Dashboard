import { useState, useEffect } from 'react'
import { apiFetch } from '../../api'
import { useTime } from '../../contexts/TimeContext'
import { formatDuration } from '../../places'
import { Button, Card, Field, Pill, Switch } from '../../ui'
import { VisitSubPlaces } from './VisitSubPlaces'

// Visit times are shown in the trip time mode (Local / UTC / Both), with the place's own timezone as "local"
// (from the API); without one, the trip's zone at that moment.
function VisitRow({ visit, timezone, onUpdate, subs, showToast }) {
  const { range } = useTime()
  const [editing, setEditing]   = useState(false)
  const [notesInput, setNotes]  = useState(visit.notes ?? '')
  const [saving, setSaving]     = useState(false)
  const [showSubs, setShowSubs] = useState(false)

  async function saveNotes() {
    setSaving(true)
    try {
      const resp = await apiFetch(`/api/places/visits/${visit.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: notesInput || null }),
      })
      const d = await resp.json()
      if (resp.ok) {
        onUpdate(d)
        setEditing(false)
      } else {
        showToast(`✗ ${d.detail || d.error || 'Save failed'}`, 'var(--red)')
      }
    } finally {
      setSaving(false)
    }
  }

  const dur = formatDuration(visit.duration_mins)
  return (
    <div className="tn-item">
      <p>{visit.arrived_at ? range(visit.arrived_at, visit.departed_at, { ongoing: visit.is_ongoing, tz: timezone }) : '—'}{' '}
        {visit.is_ongoing && <Pill tone="green">Ongoing</Pill>} {visit.sub_place_unknown && <Pill tone="orange">Sub-place unknown</Pill>}</p>
      <p className="tn-foot">{dur ? `${dur} · ` : ''}{visit.notes || 'No notes'}</p>
      <div className="tn-actions">
        <Button kind="plain" onClick={() => setShowSubs(v => !v)}>{showSubs ? 'Hide sub-places' : 'Sub-places'}</Button>
        <Button kind="plain" onClick={() => { setEditing(e => !e); setNotes(visit.notes ?? '') }}>Edit notes</Button>
      </div>
      {showSubs && <VisitSubPlaces visit={visit} subs={subs} timezone={timezone} showToast={showToast} />}
      {editing && (
        <>
          <Field label="Visit notes" as="textarea" rows={3} value={notesInput} onChange={e => setNotes(e.target.value)} autoFocus />
          <div className="tn-actions">
            <Button onClick={saveNotes} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
            <Button kind="plain" onClick={() => { setEditing(false); setNotes(visit.notes ?? '') }}>Cancel</Button>
          </div>
        </>
      )}
    </div>
  )
}

export function Visits({ place, subs, showToast }) {
  const [visits, setVisits]     = useState(null)
  const [timezone, setTimezone] = useState(place.timezone)
  const [unnotedOnly, setUnnotedOnly] = useState(false)

  useEffect(() => {
    setVisits(null)
    setTimezone(place.timezone)
    apiFetch(`/api/places/${place.id}/visits`)
      .then(async resp => {
        const d = await resp.json()
        if (!resp.ok) return
        setVisits(d.visits)
        // The API is the source of truth for the place's timezone; place.timezone (set above) is the fallback.
        if (d.timezone) setTimezone(d.timezone)
      })
      .catch(() => {})
  }, [place.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = unnotedOnly ? (visits ?? []).filter(v => !v.notes) : (visits ?? [])
  return (
    <Card title="Visits">
      <Switch label="Only visits without notes" checked={unnotedOnly} onChange={setUnnotedOnly} />
      {visits === null
        ? <p className="tn-foot">Loading…</p>
        : shown.length === 0
          ? <p className="tn-foot">No visits{unnotedOnly ? ' without notes' : ''}</p>
          : shown.map(v => (
            <VisitRow key={v.id} visit={v} timezone={timezone} subs={subs} showToast={showToast}
              onUpdate={updated => setVisits(vs => vs.map(x => x.id === updated.id ? updated : x))} />
          ))}
    </Card>
  )
}
