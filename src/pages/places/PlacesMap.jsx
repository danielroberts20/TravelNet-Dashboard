// The map at the top of the Places page.
//
// What it shows depends on what you picked in the list:
//   - ticked places (two or more): their circles, and which of them overlap (and by how much)
//   - one selected place: its circle and its sub-places, and (ticked in Layers) a dot for every stop there
//   - nothing: every place, so you can find one
// "Adjust on map" (a place) or "Move on map" (a sub-place) turns one circle into handles: drag the
// centre, drag the edge for the radius, then Save. Right-click or long-press adds a place or sub-place there.
import { useCallback, useEffect, useMemo, useState } from 'react'
import TravelMap from '../../components/map/TravelMap'
import { destination, overlaps, placesContaining } from '../../components/map/geo'
import { stopPoints } from './stops'
import { apiFetch } from '../../api'

const MAP_HEIGHT = 'clamp(260px, 42vh, 460px)'
const MAP_TOGGLES = ['places', 'subs', 'stops']
const SUB_MAX_M = 500
const PLACE_MIN_M = 25
const PLACE_MAX_M = 3000
const NO_POINTS = []

const radiusOf = (p) => p.effective_radius_m ?? p.radius_m ?? 500
const nameOf = (p) => p.label || `Place ${p.id}`
const errText = (d) => d?.detail?.message ?? (typeof d?.detail === 'string' ? d.detail : null) ?? d?.error ?? 'Failed'

/** [lon, lat] corners that frame these circles. */
function frame(circles) {
  const out = []
  for (const c of circles) {
    out.push(destination(c.latitude, c.longitude, 0, c.radius_m), destination(c.latitude, c.longitude, 90, c.radius_m),
             destination(c.latitude, c.longitude, 180, c.radius_m), destination(c.latitude, c.longitude, 270, c.radius_m))
  }
  return out
}

function EditBar({ target, draft, setDraft, onSave, onCancel, busy }) {
  const isSub = target.kind === 'sub'
  const max = isSub ? SUB_MAX_M : PLACE_MAX_M
  const min = isSub ? 5 : PLACE_MIN_M
  const r = draft.radius_m
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: '10px 2px 0', fontSize: 12 }}>
      <span style={{ color: 'var(--text-hi)' }}>
        {isSub ? 'Sub-place' : 'Place'}: <strong>{target.name}</strong>
      </span>
      <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--text-dim)' }}>
        {draft.latitude.toFixed(5)}, {draft.longitude.toFixed(5)}
      </span>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-dim)', flex: '1 1 220px' }}>
        Radius
        <input type="range" min={min} max={Math.max(max, r)} step={5} value={r} style={{ flex: 1, minHeight: 32 }}
          onChange={e => setDraft(d => ({ ...d, radius_m: Number(e.target.value), isDefault: false }))} />
        <input type="number" min={min} max={max} value={r} style={{ width: 70, background: 'var(--bg)', color: 'var(--text-hi)',
          border: '1px solid var(--border2)', borderRadius: 4, padding: '5px 6px', minHeight: 32 }}
          onChange={e => setDraft(d => ({ ...d, radius_m: Number(e.target.value) || min, isDefault: false }))} />
        m{draft.isDefault ? ' (default)' : ''}
      </label>
      {!isSub && !draft.isDefault && (
        <button className="btn btn-ghost btn-sm" onClick={() => setDraft(d => ({ ...d, radius_m: target.defaultRadius, isDefault: true }))}>
          Use default
        </button>
      )}
      <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
        <button className="btn btn-ghost btn-sm" onClick={onCancel} disabled={busy} style={{ minHeight: 34 }}>Cancel</button>
        <button className="btn btn-primary btn-sm" onClick={onSave} disabled={busy || r < min || r > max} style={{ minHeight: 34 }}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      <div style={{ flexBasis: '100%', fontSize: 11, color: 'var(--text-dim)' }}>
        Drag the centre dot to move it, and the edge dot to resize. Past visits are not re-checked.
      </div>
    </div>
  )
}

/**
 * @param {object} props
 * @param {Array} props.places         every place (from /api/places)
 * @param {object|null} props.selected the selected place
 * @param {number[]} props.checkedIds  ticked places
 * @param {Array} props.subs           the selected place's sub-places
 * @param {{kind: 'place'|'sub', id: number} | null} props.editTarget
 */
export function PlacesMap({
  places, selected, checkedIds, subs, editTarget, setEditTarget, onSelect, onPlaceSaved, onSubSaved,
  onAddHere, onMerge, onClearChecked, showToast,
}) {
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)

  const checked = useMemo(() => places.filter(p => checkedIds.includes(p.id)), [places, checkedIds])
  const multi = checked.length >= 2

  // Stops at the selected place: only fetched while ticked in Layers, and kept with the id they belong to.
  const [stopsOn, setStopsOn] = useState(false)
  const [stops, setStops] = useState(null)   // {id, list} or {id, error}
  const stopsId = stopsOn && !multi ? selected?.id ?? null : null
  useEffect(() => {
    if (stopsId == null) return undefined
    let stale = false
    setStops(null)
    apiFetch(`/api/places/${stopsId}/stops`)
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(errText(d)); return d })
      .then(d => { if (!stale) setStops({ id: stopsId, list: d.stops }) })
      .catch(e => { if (!stale) setStops({ id: stopsId, error: e.message }) })
    return () => { stale = true }
  }, [stopsId])
  const loaded = stopsId != null && stops?.id === stopsId ? stops : null
  const points = useMemo(() => (loaded?.list ? stopPoints(loaded.list, selected?.timezone) : NO_POINTS),
    [loaded, selected?.timezone])
  const stopsNote = !stopsOn || multi ? null
    : stopsId == null ? 'select a place to see stops'
    : !loaded ? 'loading stops…'
    : loaded.error ? `stops failed: ${loaded.error}`
    : `${points.length} stop${points.length === 1 ? '' : 's'}`

  // What is being edited, resolved to a name, a starting circle and the default radius.
  const target = useMemo(() => {
    if (!editTarget) return null
    if (editTarget.kind === 'place') {
      const p = places.find(x => x.id === editTarget.id)
      if (!p) return null
      return { ...editTarget, name: nameOf(p), defaultRadius: p.radius_m == null ? p.effective_radius_m : 500,
               start: { latitude: p.latitude, longitude: p.longitude, radius_m: radiusOf(p), isDefault: p.radius_m == null } }
    }
    const s = subs.find(x => x.id === editTarget.id)
    if (!s || !selected) return null
    return { ...editTarget, name: s.name,
             start: { latitude: s.latitude ?? selected.latitude, longitude: s.longitude ?? selected.longitude,
                      radius_m: s.radius_m ?? 50, isDefault: false } }
  }, [editTarget, places, subs, selected])

  useEffect(() => { setDraft(target ? target.start : null) }, [target?.kind, target?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const shownPlaces = useMemo(() => {
    const base = multi ? checked : places
    return base
      .filter(p => !(target?.kind === 'place' && p.id === target.id))
      .map(p => ({ ...p, selected: multi || p.id === selected?.id }))
  }, [multi, checked, places, selected, target])

  const shownSubs = useMemo(() => (multi ? [] : subs)
    .filter(s => !(target?.kind === 'sub' && s.id === target.id))
    .map(s => ({ ...s, name: s.name })), [multi, subs, target])

  const pairs = useMemo(() => multi
    ? overlaps(checked.map(p => ({ id: p.id, latitude: p.latitude, longitude: p.longitude, radius_m: radiusOf(p) })))
    : [], [multi, checked])

  // Frame: the ticked places; else the selected place with its sub-places; else everything.
  const { fitTo, fitKey } = useMemo(() => {
    if (multi) return { fitTo: frame(checked.map(p => ({ ...p, radius_m: radiusOf(p) }))), fitKey: `m:${checkedIds.join(',')}` }
    if (selected) {
      const circles = [{ ...selected, radius_m: radiusOf(selected) },
        ...subs.filter(s => s.latitude != null).map(s => ({ latitude: s.latitude, longitude: s.longitude, radius_m: s.radius_m }))]
      return { fitTo: frame(circles), fitKey: `s:${selected.id}` }
    }
    return { fitTo: places.map(p => [p.longitude, p.latitude]), fitKey: `all:${places.length}` }
  }, [multi, checked, checkedIds, selected, subs, places])

  const contextMenu = useCallback((ll) => {
    const parents = placesContaining(places, ll.lat, ll.lng)
    return [
      { label: 'Add place here', onSelect: () => onAddHere({ kind: 'place', latitude: ll.lat, longitude: ll.lng }) },
      { label: 'Add sub-place here', disabled: !parents.length,
        hint: parents.length ? `Inside ${nameOf(parents[0])}` : 'This point is not inside a place',
        onSelect: () => onAddHere({ kind: 'sub', latitude: ll.lat, longitude: ll.lng, parents }) },
    ]
  }, [places, onAddHere])

  async function save() {
    setBusy(true)
    try {
      const isSub = target.kind === 'sub'
      const body = { latitude: draft.latitude, longitude: draft.longitude,
                     radius_m: !isSub && draft.isDefault ? null : Math.round(draft.radius_m) }
      const url = isSub ? `/api/places/sub-places/${target.id}` : `/api/places/${target.id}`
      const resp = await apiFetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await resp.json().catch(() => ({}))
      if (!resp.ok) { showToast(`✗ ${errText(d)}`, 'var(--red)'); return }
      showToast('✓ Saved', 'var(--green)')
      if (isSub) onSubSaved(d); else onPlaceSaved(d)
      setEditTarget(null)
    } catch (e) {
      showToast(`✗ ${e.message}`, 'var(--red)')
    } finally {
      setBusy(false)
    }
  }

  const edit = draft ? { latitude: draft.latitude, longitude: draft.longitude, radius_m: draft.radius_m,
                         onChange: c => setDraft(d => ({ ...d, ...c, isDefault: d.isDefault && c.radius_m === d.radius_m })) } : null
  const byId = Object.fromEntries(places.map(p => [p.id, p]))

  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border2)', borderRadius: 8, padding: 10, marginBottom: 16 }}>
      <TravelMap
        places={shownPlaces} subPlaces={shownSubs} edit={edit} points={points} onStops={setStopsOn}
        fitTo={fitTo} fitKey={fitKey} contextMenu={contextMenu}
        onPlaceClick={id => { if (!editTarget) onSelect(id) }}
        height={MAP_HEIGHT} toggles={MAP_TOGGLES}
      >
        <div style={{ position: 'absolute', left: 8, bottom: 38, zIndex: 2, background: 'rgba(13,15,20,.85)', border: '1px solid #2a3045',
          borderRadius: 6, padding: '5px 8px', fontSize: 11, color: '#c8cfe0', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <span><span style={{ color: '#3d8ef0' }}>◯</span> {multi ? 'ticked' : 'selected'}</span>
          {!multi && <span><span style={{ color: '#34c47c' }}>◯</span> place</span>}
          {!multi && <span><span style={{ color: '#b78cf2' }}>◌</span> sub-place</span>}
          {stopsNote && <span><span style={{ color: '#f0b83d' }}>●</span> {stopsNote}</span>}
          <span style={{ color: '#5a6480' }}>right-click / long-press to add</span>
        </div>
      </TravelMap>

      {target && draft && (
        <EditBar target={target} draft={draft} setDraft={setDraft} onSave={save} onCancel={() => setEditTarget(null)} busy={busy} />
      )}

      {!target && multi && (
        <div style={{ padding: '10px 2px 0', fontSize: 12 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <strong style={{ color: 'var(--text-hi)' }}>{checked.length} places ticked</strong>
            <span style={{ color: 'var(--text-dim)' }}>
              {pairs.length ? `${pairs.length} overlapping pair${pairs.length === 1 ? '' : 's'}` : 'no overlaps'}
            </span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              <button className="btn btn-ghost btn-sm" onClick={onClearChecked} style={{ minHeight: 34 }}>Clear</button>
              <button className="btn btn-primary btn-sm" onClick={onMerge} style={{ minHeight: 34 }}>Merge into a larger place…</button>
            </div>
          </div>
          {pairs.length > 0 && (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--text-dim)', lineHeight: 1.6 }}>
              {pairs.slice(0, 12).map(o => (
                <li key={`${o.a}-${o.b}`}>
                  <span style={{ color: 'var(--text-hi)' }}>{nameOf(byId[o.a])}</span> and{' '}
                  <span style={{ color: 'var(--text-hi)' }}>{nameOf(byId[o.b])}</span>: overlap {o.overlap_m} m
                  {' '}(centres {o.distance_m} m apart)
                </li>
              ))}
              {pairs.length > 12 && <li>and {pairs.length - 12} more</li>}
            </ul>
          )}
        </div>
      )}
      {!target && checked.length === 1 && (
        <div style={{ padding: '10px 2px 0', fontSize: 12, color: 'var(--text-dim)' }}>
          Tick one more place to compare circles or merge them.
        </div>
      )}
    </div>
  )
}
