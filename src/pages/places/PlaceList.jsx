import { FILTERS, SORTS, formatDuration } from '../../places'
import { Button, Card, Field, Row, Toggles } from '../../ui'

// Green: named and has notes. Orange: named. Grey: not named.
const dot = (p) => (p.label !== null && p.notes !== null ? ['green', 'Named, with notes']
  : p.label !== null ? ['orange', 'Named, no notes'] : ['gray', 'Not named'])

function PlaceRow({ place, selected, checked, query, onSelect, onCheck }) {
  const matched = query ? (place.sub_place_names ?? []).filter(n => n.toLowerCase().includes(query)) : []
  const dur = formatDuration(place.total_time_mins)
  const [tone, state] = dot(place)
  return (
    <div className={selected ? 'tn-pick tn-pick-on' : 'tn-pick'}>
      <label title="Tick to compare or merge">
        <input type="checkbox" checked={checked} aria-label={`Tick ${place.label ?? 'place ' + place.id} to compare`}
          onChange={e => onCheck(e.target.checked)} />
      </label>
      <Row onClick={onSelect}
        title={<><span className={`tn-dot tn-tone-${tone}`} title={state} style={{ display: 'inline-block', marginRight: 8 }} />{place.label ?? 'Unlabelled'}</>}
        sub={<>
          {place.display_name ?? 'No address yet'}
          {matched.length > 0 && <><br />Sub-place: {matched.join(', ')}</>}
          <br />{place.visit_count} visit{place.visit_count !== 1 ? 's' : ''}{dur ? ` · ${dur}` : ''}
        </>} />
    </div>
  )
}

/** Search, filters and sorting, then the places. Ticking two or more compares them on the map. */
export function PlaceList({ places, visible, loading, selectedId, checkedIds, query, setQuery, sort, setSort, on, setOn, onSelect, onCheck }) {
  const q = query.trim().toLowerCase()
  const filtering = on.size > 0 || q !== ''
  const toggle = (key) => setOn(prev => { const next = new Set(prev); if (!next.delete(key)) next.add(key); return next })
  const count = !places ? 'Places'
    : filtering ? `${visible.length} of ${places.length} place${places.length !== 1 ? 's' : ''}`
      : `${places.length} place${places.length !== 1 ? 's' : ''}`
  return (
    <div className="tn-stack">
      <Card title={count} aside={filtering && <Button kind="plain" onClick={() => { setQuery(''); setOn(new Set()) }}>Clear</Button>}>
        <Field label="Search name, sub-place, notes, address or ID" type="search" value={query} onChange={e => setQuery(e.target.value)} />
        <Field label="Sort by" as="select" value={sort} onChange={e => setSort(e.target.value)}>
          {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Field>
        <div className="tn-toolbar">
          <Toggles label="Filters" options={FILTERS} on={on} onToggle={toggle} />
        </div>
        <div className="tn-rows tn-scroll">
          {loading && !places
            ? <p className="tn-foot">Loading…</p>
            : visible.length === 0
              ? <p className="tn-foot">{filtering ? 'No places match these filters' : 'No places'}</p>
              : visible.map(p => (
                <PlaceRow key={p.id} place={p} query={q} selected={selectedId === p.id} checked={checkedIds.includes(p.id)}
                  onSelect={() => onSelect(p.id)} onCheck={ticked => onCheck(p.id, ticked)} />
              ))}
        </div>
      </Card>
    </div>
  )
}
