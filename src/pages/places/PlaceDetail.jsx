import { useState, useEffect } from 'react'
import { apiFetch } from '../../api'
import { appleMapsUrl } from '../../utils'
import { useTime } from '../../contexts/TimeContext'
import { formatDuration } from '../../places'
import { Button, Card, Field, Pill } from '../../ui'
import { DeletePlaceModal } from './DeletePlaceModal'
import { SubPlaces } from './SubPlaces'
import { Visits } from './Visits'

export function CoordLink({ place }) {
  return (
    <a href={appleMapsUrl(place.latitude, place.longitude, place.label)}
      target="_blank" rel="noopener noreferrer" title="Open in Apple Maps">
      {place.latitude.toFixed(4)}°, {place.longitude.toFixed(4)}°
    </a>
  )
}

/** One place: what it is, its name and notes, its sub-places and its visits. `kind` is the model's place type. */
export function PlaceDetail({ place, kind, onPlaceUpdate, onDeleted, subs, onSubsChange, subsReloadKey, onEditOnMap, query, showToast }) {
  const { fmt } = useTime()
  const [labelInput, setLabel]  = useState(place.label ?? '')
  const [notesInput, setNotes]  = useState(place.notes ?? '')
  const [saving, setSaving]     = useState(false)
  const [geocoding, setGeocoding] = useState(false)
  const [displayName, setDisplayName] = useState(place.display_name)
  const [isGeocoded, setIsGeocoded]   = useState(place.is_geocoded)
  const [deleteOpen, setDeleteOpen] = useState(false)

  useEffect(() => {
    setLabel(place.label ?? '')
    setNotes(place.notes ?? '')
    setDisplayName(place.display_name)
    setIsGeocoded(place.is_geocoded)
  }, [place.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSave() {
    setSaving(true)
    try {
      const resp = await apiFetch(`/api/places/${place.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: labelInput || null, notes: notesInput || null }),
      })
      const d = await resp.json()
      if (resp.ok) {
        onPlaceUpdate(d)
        showToast('✓ Saved', 'var(--green)')
      } else {
        showToast(`✗ ${d.detail || d.error || 'Save failed'}`, 'var(--red)')
      }
    } catch (e) {
      showToast(`✗ ${e.message}`, 'var(--red)')
    } finally {
      setSaving(false)
    }
  }

  async function handleGeocode() {
    setGeocoding(true)
    try {
      const resp = await apiFetch(`/api/places/${place.id}/geocode`, { method: 'POST' })
      const d = await resp.json()
      if (resp.ok) {
        setDisplayName(d.display_name)
        setIsGeocoded(true)
        onPlaceUpdate({ ...place, display_name: d.display_name, is_geocoded: true })
        showToast('✓ Address found', 'var(--green)')
      } else {
        showToast(`✗ ${d.detail || d.error || 'Address lookup failed'}`, 'var(--red)')
      }
    } catch (e) {
      showToast(`✗ ${e.message}`, 'var(--red)')
    } finally {
      setGeocoding(false)
    }
  }

  const dur = formatDuration(place.total_time_mins)

  return (
    <>
      <Card title={place.label ?? 'Unlabelled'}>
        <p className="tn-foot">{displayName ?? 'No address yet'}</p>
        {!isGeocoded && (
          <Button kind="tinted" onClick={handleGeocode} disabled={geocoding}>{geocoding ? 'Looking up…' : 'Look up address'}</Button>
        )}
        <dl className="tn-facts">
          {kind && (
            <div><dt>Type</dt><dd>{kind.label} <Pill tone={kind.confirmed ? 'green' : 'gray'}>{kind.sure}</Pill></dd></div>
          )}
          <div><dt>Visits</dt><dd>{place.visit_count}{dur ? ` · ${dur} in total` : ''}</dd></div>
          <div><dt>First seen</dt><dd>{fmt(place.first_seen, { tz: place.timezone })}</dd></div>
          <div><dt>Radius</dt><dd>{place.effective_radius_m ?? 500} m{place.radius_m == null ? ' (default)' : ''}</dd></div>
          <div><dt>Position</dt><dd><CoordLink place={place} /></dd></div>
        </dl>
        <div className="tn-actions">
          <Button kind="tinted" onClick={() => onEditOnMap({ kind: 'place', id: place.id })}>Move or resize on map</Button>
        </div>
      </Card>

      <Card title="Name and notes">
        <Field label="Name" value={labelInput} onChange={e => setLabel(e.target.value)} placeholder="e.g. Camp Office" />
        <Field label="Notes" as="textarea" rows={3} value={notesInput} onChange={e => setNotes(e.target.value)} />
        <div className="tn-actions">
          <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      </Card>

      <SubPlaces place={place} showToast={showToast} reloadKey={subsReloadKey} onSubsChange={onSubsChange}
        onEditOnMap={sp => onEditOnMap({ kind: 'sub', id: sp.id })} query={query}
        onNames={names => onPlaceUpdate({ id: place.id, sub_place_names: names, sub_place_count: names.length })} />

      <Visits place={place} subs={subs} showToast={showToast} />

      <div>
        <Button kind="danger" onClick={() => setDeleteOpen(true)}>Delete place…</Button>
      </div>
      <DeletePlaceModal place={place} open={deleteOpen} onClose={() => setDeleteOpen(false)} onDeleted={onDeleted} />
    </>
  )
}
