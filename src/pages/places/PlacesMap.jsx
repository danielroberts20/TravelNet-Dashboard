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
import { apiFetch, apiJson } from '../../api'
import { Button } from '../../ui'

const MAP_HEIGHT = 'clamp(260px, 42vh, 460px)'
const MAP_TOGGLES = ['places', 'subs', 'stops']
const SUB_MAX_M = 500
const PLACE_MIN_M = 25
const PLACE_MAX_M = 3000
const NO_POINTS = []
const loadCoverage = (query) => apiJson(`/api/location/coverage?${query}`)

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
    <div className="tn-pad">
      <p>
        {isSub ? 'Sub-place' : 'Place'}: <strong>{target.name}</strong>{' '}
        <span className="tn-foot">{draft.latitude.toFixed(5)}, {draft.longitude.toFixed(5)}</span>
      </p>
      <div className="tn-toolbar">
        <input type="range" className="tn-range" aria-label="Radius" min={min} max={Math.max(max, r)} step={5} value={r}
          onChange={e => setDraft(d => ({ ...d, radius_m: Number(e.target.value), isDefault: false }))} />
        <label className="tn-field" style={{ flex: '0 0 120px', minWidth: 120 }}>Radius (m){draft.isDefault ? ', default' : ''}
          <input type="number" min={min} max={max} value={r}
            onChange={e => setDraft(d => ({ ...d, radius_m: Number(e.target.value) || min, isDefault: false }))} />
        </label>
      </div>
      <div className="tn-actions">
        <Button onClick={onSave} disabled={busy || r < min || r > max}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button kind="plain" onClick={onCancel} disabled={busy}>Cancel</Button>
        {!isSub && !draft.isDefault && (
          <Button kind="plain" onClick={() => setDraft(d => ({ ...d, radius_m: target.defaultRadius, isDefault: true }))}>Use default</Button>
        )}
      </div>
      <p className="tn-foot">Drag the centre dot to move it, and the edge dot to resize. Past visits are not re-checked.</p>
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
    <section className="tn-card tn-card-flush" aria-label="Places map">
      <TravelMap
        places={shownPlaces} subPlaces={shownSubs} edit={edit} points={points} onStops={setStopsOn}
        fitTo={fitTo} fitKey={fitKey} contextMenu={contextMenu} loadCoverage={loadCoverage}
        onPlaceClick={id => { if (!editTarget) onSelect(id) }}
        height={MAP_HEIGHT} toggles={MAP_TOGGLES}
      />
      <div className="tn-pad">
        <div className="tn-legend">
          <span className="tn-tone-blue"><i />{multi ? 'Ticked' : 'Selected'}</span>
          {!multi && <span className="tn-tone-green"><i />Place</span>}
          {!multi && <span className="tn-tone-indigo"><i />Sub-place</span>}
          {stopsNote && <span className="tn-tone-orange"><i />{stopsNote}</span>}
          <span>Press and hold, or right-click, to add</span>
        </div>
      </div>

      {target && draft && (
        <EditBar target={target} draft={draft} setDraft={setDraft} onSave={save} onCancel={() => setEditTarget(null)} busy={busy} />
      )}

      {!target && multi && (
        <div className="tn-pad">
          <p><strong>{checked.length} places ticked</strong>{' '}
            <span className="tn-foot">{pairs.length ? `${pairs.length} overlapping pair${pairs.length === 1 ? '' : 's'}` : 'no overlaps'}</span></p>
          <div className="tn-actions">
            <Button onClick={onMerge}>Merge into a larger place…</Button>
            <Button kind="plain" onClick={onClearChecked}>Clear</Button>
          </div>
          {pairs.length > 0 && (
            <div className="tn-foot">
              {pairs.slice(0, 12).map(o => (
                <p key={`${o.a}-${o.b}`}>
                  {nameOf(byId[o.a])} and {nameOf(byId[o.b])}: overlap {o.overlap_m} m (centres {o.distance_m} m apart)
                </p>
              ))}
              {pairs.length > 12 && <p>and {pairs.length - 12} more</p>}
            </div>
          )}
        </div>
      )}
      {!target && checked.length === 1 && <p className="tn-foot tn-pad">Tick one more place to compare circles or merge them.</p>}
    </section>
  )
}
