import { useState, useEffect, useCallback } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { apiFetch } from '../../api'
import { useToast } from '../../components/Toast'
import { usePolling } from '../../hooks/usePolling'
import InsightList from '../../insights/InsightList'
import { AddHereModal } from '../../components/map/AddHereModal'
import { listPlaces } from '../../places'
import { Button, Card, Empty } from '../../ui'
import { PlacesMap } from '../places/PlacesMap'
import { MergeModal } from '../places/MergeModal'
import { PlaceList } from '../places/PlaceList'
import { PlaceDetail } from '../places/PlaceDetail'
import { LocationScreen } from './LocationScreen'

/** Places list and map. `?place=<id>` opens that place; `?merge=3,9` opens the merge dialog on those. */
export default function PlacesPage() {
  const [params] = useSearchParams()
  const wantedPlace = Number(params.get('place')) || null
  const page = usePolling('/api/v1/location/places', 60000)
  const [places, setPlaces]           = useState(null)
  const [selectedId, setSelectedId]   = useState(null)
  const [on, setOn]                   = useState(() => new Set())     // filters ticked
  const [query, setQuery]             = useState('')
  const [sort, setSort]               = useState('recent')
  const [loading, setLoading]         = useState(true)
  const [adding, setAdding]           = useState(false)
  const [checkedIds, setCheckedIds]   = useState([])
  const [editTarget, setEditTarget]   = useState(null)
  const [selectedSubs, setSelectedSubs] = useState([])
  const [subsReloadKey, setSubsReloadKey] = useState(0)
  const [addTarget, setAddTarget]     = useState(null)
  const [mergeOpen, setMergeOpen]     = useState(false)
  const { Toast, showToast }          = useToast()
  const reloadPage = page.reload

  const selectPlace = useCallback(id => { setSelectedId(id); setEditTarget(null); setSelectedSubs([]) }, [])
  const toggleChecked = (id, ticked) => setCheckedIds(ids => ticked ? [...new Set([...ids, id])] : ids.filter(x => x !== id))

  function handleAdded(d) {
    reloadPage()
    if (addTarget?.kind === 'sub') {
      const parent = Number(d.known_place_id ?? addTarget.parents?.[0]?.id)
      if (parent === selectedId) setSubsReloadKey(k => k + 1)
      else if (parent) selectPlace(parent)
      return
    }
    loadPlaces().then(() => selectPlace(d.id))
  }

  function handleMerged(d) {
    setMergeOpen(false)
    setCheckedIds([])
    reloadPage()
    loadPlaces().then(() => d.place?.id && selectPlace(d.place.id))
  }

  useEffect(() => { loadPlaces().then(() => { if (wantedPlace) selectPlace(wantedPlace) }) }, [])   // eslint-disable-line react-hooks/exhaustive-deps

  // A link to a place from further down this page opens it and goes back up.
  const { key: visit } = useLocation()
  useEffect(() => {
    if (!wantedPlace || !places) return
    selectPlace(wantedPlace)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [visit])   // eslint-disable-line react-hooks/exhaustive-deps

  // `?merge=3,9` (from a review card) ticks those places and opens the merge dialog once they have loaded.
  const wantedMerge = params.get('merge')
  const [mergeOpened, setMergeOpened] = useState(false)
  useEffect(() => {
    if (!wantedMerge || mergeOpened || !places) return
    const ids = wantedMerge.split(',').map(Number).filter(id => places.some(p => p.id === id))
    setMergeOpened(true)
    if (ids.length > 1) { setCheckedIds(ids); setMergeOpen(true) }
  }, [wantedMerge, mergeOpened, places])

  async function handleAddCurrent() {
    if (!window.confirm('Add your current location as a known place now?')) return
    setAdding(true)
    try {
      const resp = await apiFetch('/api/places/add-current', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const d = await resp.json()
      if (resp.ok) {
        setPlaces(ps => [d, ...(ps ?? [])])
        selectPlace(d.id)
        reloadPage()
        showToast('✓ Added current location', 'var(--green)')
      } else {
        const detail = d.detail?.message ?? d.detail ?? d.error ?? 'Add failed'
        if (resp.status === 409 && d.detail?.place_id) selectPlace(d.detail.place_id)
        showToast(`✗ ${detail}`, 'var(--red)')
      }
    } catch (e) {
      showToast(`✗ ${e.message}`, 'var(--red)')
    } finally {
      setAdding(false)
    }
  }

  async function loadPlaces() {
    setLoading(true)
    try {
      const resp = await apiFetch('/api/places')
      const d = await resp.json()
      if (resp.ok) setPlaces(d.places)
    } finally {
      setLoading(false)
    }
  }

  function handleDeleted(d) {
    setPlaces(ps => ps.filter(p => p.id !== d.id))
    setCheckedIds(ids => ids.filter(x => x !== d.id))
    selectPlace(null)
    reloadPage()
    showToast(`✓ Deleted place ${d.id}`, 'var(--green)')
  }

  function updatePlace(updated) {
    setPlaces(ps => ps.map(p => p.id === updated.id ? { ...p, ...updated } : p))
  }

  const q = query.trim().toLowerCase()
  const visiblePlaces = listPlaces(places ?? [], { on, query, sort })
  const selectedPlace = places?.find(p => p.id === selectedId) ?? null
  const kind = page.data?.types.find(t => t.place_id === selectedId) ?? null

  return (
    <LocationScreen data={page.data} error={page.data ? null : page.error}>
      {places && (
        <PlacesMap
          places={places} selected={selectedPlace} checkedIds={checkedIds} subs={selectedSubs}
          editTarget={editTarget} setEditTarget={setEditTarget} onSelect={selectPlace}
          onPlaceSaved={updatePlace} onSubSaved={() => setSubsReloadKey(k => k + 1)}
          onAddHere={setAddTarget} onMerge={() => setMergeOpen(true)} onClearChecked={() => setCheckedIds([])}
          showToast={showToast}
        />
      )}

      <div className="tn-toolbar" style={{ marginTop: 0, alignItems: 'center' }}>
        <p className="tn-foot" style={{ flex: 1 }}>{page.data?.summary}</p>
        <Button kind="tinted" onClick={handleAddCurrent} disabled={adding}>
          {adding ? 'Adding…' : 'Add current location'}
        </Button>
      </div>

      <div className={selectedPlace ? 'tn-split tn-split-picked' : 'tn-split'}>
        <PlaceList
          places={places} visible={visiblePlaces} loading={loading} selectedId={selectedId} checkedIds={checkedIds}
          query={query} setQuery={setQuery} sort={sort} setSort={setSort} on={on} setOn={setOn}
          onSelect={selectPlace} onCheck={toggleChecked}
        />
        <div className="tn-stack">
          {selectedPlace
            ? (
              <>
                <Button kind="plain" className="tn-btn tn-btn-plain tn-back" onClick={() => selectPlace(null)}>‹ All places</Button>
                <PlaceDetail key={selectedId} place={selectedPlace} kind={kind} onPlaceUpdate={updatePlace} onDeleted={handleDeleted}
                  subs={selectedSubs} onSubsChange={setSelectedSubs} subsReloadKey={subsReloadKey} query={q} showToast={showToast}
                  onEditOnMap={t => { setEditTarget(t); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />
              </>
            )
            : <Card><Empty title="No place picked">Pick a place from the list or the map.</Empty></Card>}
        </div>
      </div>

      <InsightList insights={page.data?.insights} />

      <AddHereModal target={addTarget} onClose={() => setAddTarget(null)} onDone={handleAdded} showToast={showToast} />
      <MergeModal open={mergeOpen} places={(places ?? []).filter(p => checkedIds.includes(p.id))}
        onClose={() => setMergeOpen(false)} onMerged={handleMerged} showToast={showToast} />
      <Toast />
    </LocationScreen>
  )
}
