import { useState, useEffect } from 'react'
import { apiFetch } from '../../api'
import { distanceM } from '../../places'
import { Button, Card, Field } from '../../ui'

const EMPTY_SUB = { name: '', type: '', notes: '', latitude: '', longitude: '', radius_m: '50', wifi_ssid: '' }

function SubPlaceForm({ initial, place, parentRadius, types, onSubmit, onCancel, submitting, submitLabel }) {
  const [f, setF] = useState(initial)
  const set = k => e => setF(prev => ({ ...prev, [k]: e.target.value }))

  const hasPin = f.latitude !== '' && f.longitude !== ''
  const halfPin = (f.latitude === '') !== (f.longitude === '')
  const dist = hasPin ? distanceM(place.latitude, place.longitude, parseFloat(f.latitude), parseFloat(f.longitude)) : null
  const outside = dist != null && parentRadius != null && dist > parentRadius

  function submit() {
    onSubmit({
      name: f.name,
      type: f.type || null,
      notes: f.notes || null,
      latitude: hasPin ? parseFloat(f.latitude) : null,
      longitude: hasPin ? parseFloat(f.longitude) : null,
      radius_m: parseInt(f.radius_m, 10) || 50,
      wifi_ssid: f.wifi_ssid || null,
    })
  }

  return (
    <div className="tn-item">
      <div className="tn-fields">
        <Field label="Name" value={f.name} onChange={set('name')} placeholder="e.g. Bookshop" />
        <Field label="Type" value={f.type} onChange={set('type')} list="sub-place-types" placeholder="Pick or type your own" />
      </div>
      <datalist id="sub-place-types">{types.map(t => <option key={t.id} value={t.name} />)}</datalist>
      <Field label="Notes" as="textarea" rows={2} value={f.notes} onChange={set('notes')} />
      <div className="tn-fields">
        <Field label="Latitude" value={f.latitude} onChange={set('latitude')} placeholder="optional" inputMode="decimal" />
        <Field label="Longitude" value={f.longitude} onChange={set('longitude')} placeholder="optional" inputMode="decimal" />
        <Field label="Radius (m)" value={f.radius_m} onChange={set('radius_m')} inputMode="numeric" />
      </div>
      <Button kind="plain" onClick={() => setF(prev => ({ ...prev, latitude: String(place.latitude), longitude: String(place.longitude) }))}>
        Use the place&apos;s position
      </Button>
      {halfPin && <p className="tn-note tn-tone-red">Set both latitude and longitude, or neither</p>}
      {outside && (
        <p className="tn-note tn-tone-orange">
          {Math.round(dist)} m from the place (radius {Math.round(parentRadius)} m). You can still save.
        </p>
      )}
      <Field label="Wi-Fi name" value={f.wifi_ssid} onChange={set('wifi_ssid')} placeholder="optional, helps detect this sub-place" />
      <div className="tn-actions">
        <Button onClick={submit} disabled={submitting || halfPin || !f.name.trim()}>{submitting ? 'Saving…' : submitLabel}</Button>
        <Button kind="plain" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

const subToForm = (sp) => ({
  name: sp.name, type: sp.type ?? '', notes: sp.notes ?? '',
  latitude: sp.latitude == null ? '' : String(sp.latitude),
  longitude: sp.longitude == null ? '' : String(sp.longitude),
  radius_m: String(sp.radius_m), wifi_ssid: sp.wifi_ssid ?? '',
})

export function SubPlaces({ place, showToast, reloadKey, onSubsChange, onEditOnMap, onNames, query }) {
  const [subs, setSubs]       = useState(null)
  const [types, setTypes]     = useState([])
  const [parentRadius, setParentRadius] = useState(null)
  const [adding, setAdding]   = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setSubs(null); setAdding(false); setEditingId(null)
    load()
  }, [place.id, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onSubsChange?.(subs ?? [])
    if (subs) onNames?.(subs.map(s => s.name))   // keeps the list search current after an add, rename or archive
  }, [subs]) // eslint-disable-line react-hooks/exhaustive-deps

  async function load() {
    try {
      const [r1, r2] = await Promise.all([
        apiFetch(`/api/places/${place.id}/sub-places`),
        apiFetch('/api/places/sub-place-types'),
      ])
      if (r1.ok) {
        const d = await r1.json()
        setSubs(d.sub_places); setParentRadius(d.parent_radius_m)
      }
      if (r2.ok) setTypes((await r2.json()).types)
    } catch {}
  }

  async function send(url, method, body, okMsg, after) {
    setSubmitting(true)
    try {
      const resp = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      })
      const d = await resp.json()
      if (resp.ok) {
        after(d)
        showToast(okMsg, 'var(--green)')
        apiFetch('/api/places/sub-place-types').then(r => r.ok && r.json()).then(j => j && setTypes(j.types)).catch(() => {})
      } else {
        showToast(`✗ ${d.detail?.message ?? d.detail ?? d.error ?? 'Failed'}`, 'var(--red)')
      }
    } catch (e) {
      showToast(`✗ ${e.message}`, 'var(--red)')
    } finally {
      setSubmitting(false)
    }
  }

  const create = body => send(`/api/places/${place.id}/sub-places`, 'POST', body, '✓ Sub-place added',
    d => { setSubs(ss => [...(ss ?? []), d].sort((a, b) => a.name.localeCompare(b.name))); setAdding(false) })

  const update = id => body => send(`/api/places/sub-places/${id}`, 'PATCH', body, '✓ Saved',
    d => { setSubs(ss => ss.map(x => x.id === id ? d : x)); setEditingId(null) })

  function archive(sp) {
    if (!window.confirm(`Archive "${sp.name}"? It is hidden from this list but kept in the database.`)) return
    send(`/api/places/sub-places/${sp.id}`, 'DELETE', null, '✓ Archived',
      () => setSubs(ss => ss.filter(x => x.id !== sp.id)))
  }

  return (
    <Card title={`Sub-places${subs ? ` (${subs.length})` : ''}`}
      aside={!adding && <Button kind="plain" onClick={() => { setAdding(true); setEditingId(null) }}>Add</Button>}>
      {adding && (
        <SubPlaceForm initial={EMPTY_SUB} place={place} parentRadius={parentRadius} types={types}
          onSubmit={create} onCancel={() => setAdding(false)} submitting={submitting} submitLabel="Add sub-place" />
      )}
      {subs === null
        ? <p className="tn-foot">Loading…</p>
        : subs.length === 0 && !adding
          ? <p className="tn-foot">None yet. Add distinct spots that sit inside this place.</p>
          : subs.map(sp => editingId === sp.id
              ? <SubPlaceForm key={sp.id} initial={subToForm(sp)} place={place} parentRadius={parentRadius}
                  types={types} onSubmit={update(sp.id)} onCancel={() => setEditingId(null)}
                  submitting={submitting} submitLabel="Save" />
              : (
                <div key={sp.id} className={query && sp.name.toLowerCase().includes(query) ? 'tn-item tn-pick-on' : 'tn-item'}>
                  <p>{sp.name}{' '}
                    <span className="tn-foot">
                      {[sp.type, sp.latitude != null && `${sp.radius_m} m circle`, sp.wifi_ssid && `Wi-Fi ${sp.wifi_ssid}`].filter(Boolean).join(' · ')}
                    </span>
                  </p>
                  {sp.notes && <p className="tn-foot" style={{ whiteSpace: 'pre-wrap' }}>{sp.notes}</p>}
                  <div className="tn-actions">
                    <Button kind="plain" onClick={() => onEditOnMap?.(sp)}>{sp.latitude != null ? 'Move on map' : 'Place on map'}</Button>
                    <Button kind="plain" onClick={() => { setEditingId(sp.id); setAdding(false) }}>Edit</Button>
                    <Button kind="plain" onClick={() => archive(sp)}>Archive</Button>
                  </div>
                </div>
              ))}
    </Card>
  )
}
