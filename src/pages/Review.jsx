import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { apiJson } from '../api'
import { usePolling } from '../hooks/usePolling'
import { lazyPage } from '../lazyPage'
import { recentUndoText } from '../recentActions'
import { REVIEW_KEYS, batchUndoText, bulkOutcome, isTyping, keyIntent, refocus, stepFocus, toggled } from '../reviewCard'
import { filterSearch, listUrl, plan, postBody, readFilters } from '../reviewInbox'
import { Button, Card, Empty, Field, Screen, Segmented, Sheet, Skeleton, StatusLine, STATUS_TONE } from '../ui'
import ActionSheet from './review/ActionSheet'
import BulkSheet, { post } from './review/BulkSheet'
import ReviewCard from './review/ReviewCard'
import { AutoHandled, Groups, Recent, RuleOffer, Rules } from './review/Views'

// Old and rarely opened, so it loads on its own.
const NameSheet = lazyPage(() => import('./finance/NameSheet'))

// The pages the inbox replaces, kept for now as a way back.
const OLD_TABS = {
  finance: [['/finance/review?old=1', 'Finance review'], ['/finance/categories?old=1', 'Categories']],
  location: [['/location/review?old=1', 'Location review']],
  health: [['/health/review?old=1', 'Health review']],
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** What a scan or a sample found, in words. */
function toolResult(key, r) {
  if (key === 'sample_categories') return r.raised ? `Added ${plural(r.raised, 'transaction')} to check` : `Nothing to add: ${r.open} already waiting`
  const found = key === 'scan_location' ? ['unnamed_places', 'jumps'] : ['hr_spikes', 'sleep_overlaps', 'low_sleep']
  const n = found.reduce((sum, k) => sum + (r[k]?.raised || 0), 0)
  return n ? `Scan done: ${plural(n, 'new card')}` : 'Scan done: nothing new'
}

/** Every card that needs an answer, in one list. The filters are in the address. */
export default function Review() {
  const [search, setSearch] = useSearchParams()
  const filters = readFilters(search)
  const { area, view, kind, item, grouped } = filters
  const listing = view === 'open' || view === 'snoozed'
  const [updating, setUpdating] = useState(false)    // places changed and their cards are being worked out again
  const page = usePolling(listUrl(filters), updating ? 4000 : 30000)
  const data = page.data
  const fresh = data && data.area === area && (!listing || (data.view === view && (data.kind || '') === kind)) ? data : null
  useEffect(() => setUpdating(!!data?.updating), [data])

  const [version, setVersion] = useState(0)          // bumps after a change, so the other views and histories reload
  const [busy, setBusy] = useState(null)             // the card or tool being worked on
  const [notice, setNotice] = useState(null)         // { text, warn, undo } at the bottom of the screen
  const [sheet, setSheet] = useState(null)           // { card, action, keys }: the form an action asks for
  const [bulk, setBulk] = useState(null)             // { ids, action, params }: the preview
  const [offer, setOffer] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [selecting, setSelecting] = useState(false)
  const [bulkAction, setBulkAction] = useState('dismiss')
  const [group, setGroup] = useState(null)           // { title, ids } while one group's cards are shown
  const [focusId, setFocusId] = useState(null)       // the card (or group) the keys act on
  const [groups, setGroups] = useState([])
  const [help, setHelp] = useState(false)
  const [naming, setNaming] = useState(null)         // { tx, places }
  const lastIndex = useRef(0)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const say = useCallback((text, { warn = false, undo = null } = {}) => {
    clearTimeout(timer.current)
    setNotice({ text, warn, undo })
    timer.current = setTimeout(() => setNotice(null), undo ? 10000 : 6000)
  }, [])

  const reload = page.reload
  const changed = useCallback(async () => {
    setVersion((v) => v + 1)
    await reload()
  }, [reload])

  const go = useCallback((next) => {
    setSelected(new Set()); setSelecting(false); setGroup(null); setFocusId(null); setOffer(null)
    setSearch(filterSearch({ ...filters, item: '', ...next }))
  }, [filters, setSearch])

  const send = useCallback(async (card, action, body) => {
    setSheet(null)
    setBusy(card.id)
    try {
      const r = await post(action.post, body)
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      say(action.done, { undo: r.action_id ? `/api/review-queue/actions/${r.action_id}/undo` : null })
      setOffer(r.rule_offer || null)
    } catch (e) {
      say(`Not saved: ${e.message}`, { warn: true })
    }
    await changed()        // after a refusal too: show the card as it is now
    setBusy(null)
  }, [say, changed])

  const act = (card, action, keys = false) => {
    if (action.direct && !action.confirm) send(card, action, postBody(action))
    else setSheet({ card, action, keys })
  }
  const carry = (card, intent, keys = false) => {
    const p = plan(card, intent)
    if (p.kind === 'run') send(card, p.action, postBody(p.action))
    else if (p.kind === 'form') setSheet({ card, action: p.action, keys })
    else if (p.message) say(p.message, { warn: true })
  }

  const undo = async (path, words) => {
    clearTimeout(timer.current)
    setNotice(null)
    try {
      const r = await post(path)
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      const [text, warn] = words ? words(r) : path.includes('/bulk/') ? [batchUndoText(r), (r.failed || []).length > 0] : ['Undone', false]
      say(text, { warn })
    } catch (e) {
      say(`Could not undo: ${e.message}`, { warn: true })
    }
    await changed()
  }

  const runTool = async (tool) => {
    setBusy(tool.key)
    try {
      const r = await apiJson(tool.post, { method: 'POST' })
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      say(toolResult(tool.key, r))
      await changed()
    } catch (e) {
      say(`That did not work: ${e.message}`, { warn: true })
    } finally {
      setBusy(null)
    }
  }

  const name = async (tx) => {
    const places = await apiJson('/api/finance/places').then((d) => d.places || []).catch(() => [])
    setNaming({ tx, places })
  }

  const bulkDone = async (action, res) => {
    setBulk(null)
    setSelected(new Set())
    setSelecting(false)
    const [text, problem] = bulkOutcome(action, res)
    say(problem ? `${text}. ${problem}` : text, {
      warn: !!problem, undo: (res.done || []).length ? `/api/review-queue/bulk/${res.batch_id}/undo` : null,
    })
    setOffer(res.rule_offer || null)
    await changed()
  }

  const cards = useMemo(() => {
    const all = listing && fresh ? fresh.items : []
    const shown = group ? all.filter((c) => group.ids.includes(c.id)) : all
    return fresh?.focus ? [fresh.focus, ...shown] : shown
  }, [fresh, group, listing])
  const pickable = view === 'open' ? cards.filter((c) => c.bulk) : []
  const picking = pickable.length > 0 && (selecting || selected.size > 0 || !!group)
  const showGroups = view === 'open' && grouped && !!fresh?.groups_available

  // Focus follows the list: after an answer the card that took its place is focused, and it scrolls into view.
  const ids = showGroups ? groups.map((g) => g.key) : cards.map((c) => c.id)
  useEffect(() => {
    const at = ids.indexOf(focusId)
    if (at !== -1) lastIndex.current = at
    else if (focusId != null && ids.length) setFocusId(refocus(ids, focusId, lastIndex.current))
  }, [data, group]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (focusId != null) document.querySelector(`[data-card="${CSS.escape(String(focusId))}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [focusId])

  const keys = useRef({})
  keys.current = { cards, ids, groups, showGroups, listing, focusId, notice, sheet, bulk, help, naming, selected, carry, undo, say, go, setGroup }
  useEffect(() => {
    const onKey = (e) => {
      const s = keys.current
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || s.sheet || s.bulk || s.help || s.naming) return
      const intent = keyIntent(e.key)
      if (!intent || intent === 'cancel') return
      if (intent === 'help') { e.preventDefault(); setHelp(true); return }
      if (intent === 'undo') { if (s.notice?.undo) s.undo(s.notice.undo); else s.say('Nothing to undo just now. Older answers are under Recent.', { warn: true }); return }
      if (!s.listing) return
      if (intent === 'next' || intent === 'prev') {
        e.preventDefault()
        setFocusId(stepFocus(s.ids, s.focusId, intent === 'next' ? 1 : -1))
        return
      }
      if (s.showGroups) {
        const g = s.groups.find((x) => x.key === s.focusId)
        if (!g) return
        if (intent === 'show') { e.preventDefault(); s.go({ grouped: false }); s.setGroup({ title: g.title, ids: g.item_ids }) }
        if (intent === 'apply' && g.suggestion) { e.preventDefault(); setBulk({ ids: g.item_ids, action: g.suggestion.action, params: g.suggestion.params }) }
        return
      }
      const card = s.cards.find((c) => c.id === s.focusId)
      if (!['apply', 'dismiss', 'snooze', 'edit', 'tick'].includes(intent)) return
      e.preventDefault()
      if (!card) { s.say('Press j to pick a card first.', { warn: true }); return }
      if (intent === 'tick') { if (card.bulk) { setSelecting(true); setSelected(toggled(s.selected, card.id)) } return }
      s.carry(card, intent, true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const card = (c) => (
    <ReviewCard key={c.id} card={c} busy={busy === c.id} focused={focusId === c.id} version={version}
      picked={selected.has(c.id)} onPick={picking && c.bulk ? (id) => setSelected(toggled(selected, id)) : null}
      onAct={act} onName={name} onUndo={(path) => undo(path)}
      onSwipe={(it, dir) => { setFocusId(it.id); carry(it, dir === 'right' ? 'apply' : 'swipe-left') }} />
  )

  const header = data || fresh
  const kinds = header?.area === area ? header.kinds : []
  const viewList = header?.area === area ? header.views : []

  return (
    <>
      <Screen title="Review" subtitle="What needs an answer?">
        <div className="tn-page">
          {page.error && !data ? <StatusLine tone="red">Could not load the queue: {page.error}</StatusLine>
            : header ? <StatusLine tone={STATUS_TONE[header.line.status]}>{header.line.text}</StatusLine>
              : <StatusLine tone="gray">Loading…</StatusLine>}

          <div className="tn-chips tn-chips-fit" role="group" aria-label="Area">
            {(data?.areas || []).map((a) => (
              <button key={a.key} type="button" aria-pressed={a.key === area}
                      onClick={() => go({ area: a.key, kind: '', view: readFilters(new URLSearchParams(filterSearch({ ...filters, area: a.key }))).view })}>
                {a.label}{a.count > 0 && <span className="tn-badge">{a.count}</span>}
              </button>
            ))}
          </div>

          <div className="tn-toolbar">
            <Field label="Show" as="select" value={view} onChange={(e) => go({ view: e.target.value, kind: '' })}>
              {viewList.map((v) => <option key={v.key} value={v.key}>{v.label}{v.count ? ` (${v.count})` : ''}</option>)}
            </Field>
            {view === 'open' && (
              <Field label="Kind" as="select" value={kind} onChange={(e) => go({ kind: e.target.value })}>
                <option value="">All kinds</option>
                {kinds.map((k) => <option key={k.key} value={k.key}>{k.label} ({k.count})</option>)}
                {kind && !kinds.some((k) => k.key === kind) && <option value={kind}>{kind.replaceAll('_', ' ')} (0)</option>}
              </Field>
            )}
          </div>

          {view === 'open' && fresh?.groups_available && (
            <Segmented label="Layout" options={['One by one', 'Grouped']} value={grouped ? 'Grouped' : 'One by one'}
                       onChange={(v) => go({ grouped: v === 'Grouped' })} />
          )}

          {fresh?.tools.map((t) => (
            <Card key={t.key}>
              <div className="tn-ask">
                <Button kind="tinted" disabled={busy === t.key} onClick={() => runTool(t)}>{busy === t.key ? 'Working…' : t.label}</Button>
                <p className="tn-ask-text">{t.help}</p>
                {fresh.category?.text && <p className="tn-ask-text"><b>Category check:</b> {fresh.category.text}</p>}
                {fresh.category && <Link className="tn-link" to={fresh.category.link}>Categoriser accuracy →</Link>}
              </div>
            </Card>
          ))}

          {offer && (
            <RuleOffer key={`${offer.group_key}|${offer.action}`} offer={offer}
              onDone={(msg) => { setOffer(null); if (msg) say(msg); changed() }}
              onError={(m) => say(`Not saved: ${m}`, { warn: true })} />
          )}

          {updating && <StatusLine tone="orange">Updating cards…</StatusLine>}

          {listing && !fresh && !page.error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
          {listing && fresh?.focus_note && <p className="tn-foot" role="status">{fresh.focus_note}</p>}
          {item && <button type="button" className="tn-link" onClick={() => go({ item: '' })}>Show the whole list</button>}

          {view === 'recent' && <Recent area={area} version={version} onUndo={(e) => undo(e.undo_post, (r) => recentUndoText({ kind: e.kind, rule: e.by_rule }, r))} />}
          {view === 'auto' && <AutoHandled version={version} onUndo={(r) => undo(r.undo_post)} />}
          {view === 'rules' && <Rules version={version} onChanged={changed} onError={(m) => say(`Not saved: ${m}`, { warn: true })} />}

          {showGroups && (
            <Groups version={version} focusKey={focusId} onData={setGroups} onBulk={setBulk}
              onShow={(g) => { go({ grouped: false }); setGroup({ title: g.title, ids: g.item_ids }) }} />
          )}

          {listing && fresh && !showGroups && (
            <>
              {group && (
                <p className="tn-foot">Showing: {group.title} <button type="button" className="tn-link" onClick={() => { setGroup(null); setSelected(new Set()) }}>Show all</button></p>
              )}
              {picking && (
                <div className="tn-selbar">
                  <Card>
                    <div className="tn-ask">
                      <Field label={`${plural(selected.size, 'card')} selected`} as="select" value={bulkAction} onChange={(e) => setBulkAction(e.target.value)}>
                        {fresh.bulk_actions.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                      </Field>
                      <div className="tn-actions">
                        <Button disabled={selected.size === 0} onClick={() => setBulk({ ids: [...selected].slice(0, 100), action: bulkAction, params: {} })}>Review and apply</Button>
                        <Button kind="plain" onClick={() => setSelected(new Set(pickable.map((c) => c.id).slice(0, 100)))}>Select all</Button>
                        <Button kind="plain" onClick={() => { setSelected(new Set()); setSelecting(false) }}>Done</Button>
                      </div>
                    </div>
                  </Card>
                </div>
              )}
              {!picking && pickable.length > 1 && (
                <button type="button" className="tn-link" onClick={() => setSelecting(true)}>Select several…</button>
              )}
              {cards.length === 0 && <Card><Empty title={fresh.empty.title}>{fresh.empty.text}</Empty></Card>}
              {cards.map(card)}
            </>
          )}

          {listing && <p className="tn-foot tn-keys-only">j/k move · a apply · d dismiss · s snooze · e edit · x tick · u undo · <button type="button" className="tn-link" onClick={() => setHelp(true)}>? all keys</button></p>}

          {OLD_TABS[area] || area === 'all' ? (
            <p className="tn-foot">
              The old review tabs, for now:{' '}
              {(OLD_TABS[area] || Object.values(OLD_TABS).flat()).map(([to, label]) => <Link key={to} className="tn-link" to={to} style={{ marginRight: 12 }}>{label}</Link>)}
            </p>
          ) : null}
        </div>

        {notice && (
          <div className={`tn-bar-fixed${notice.warn ? ' tn-bar-warn' : ''}`} role="status">
            <span>{notice.text}</span>
            {notice.undo && <Button kind="tinted" onClick={() => undo(notice.undo)}>Undo</Button>}
          </div>
        )}
        {sheet && (
          <ActionSheet key={`${sheet.card.id}-${sheet.action.id}`} card={sheet.card} action={sheet.action} keys={sheet.keys}
            busy={busy === sheet.card.id} onClose={() => setSheet(null)} onSend={send} />
        )}
        {bulk && <BulkSheet spec={bulk} actions={data?.bulk_actions || []} onClose={() => setBulk(null)} onDone={bulkDone} />}
        {help && (
          <Sheet title="Keyboard shortcuts" onClose={() => setHelp(false)}>
            <table className="tn-keys"><tbody>{REVIEW_KEYS.map(([k, d]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}</tbody></table>
            <p className="tn-cmp-note">On a phone: swipe a card right to do the suggestion, left to dismiss.</p>
          </Sheet>
        )}
      </Screen>
      {naming && (
        <div className="tn-ui" style={{ display: 'contents' }}>
          <NameSheet tx={naming.tx} places={naming.places} onClose={() => setNaming(null)}
            onSaved={(message) => { setNaming(null); say(message); changed() }} />
        </div>
      )}
    </>
  )
}
