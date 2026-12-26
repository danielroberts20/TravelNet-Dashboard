// Pure helpers for the review card (kept free of React so node:test can run them).

import { destination } from './components/map/geo.js'
import { dayLabel } from './time.js'

export const DISMISS_REASONS = [
  ['fee_folded', 'Fee folded into another row'],
  ['bank_rounding', 'Bank rounding'],
  ['known_quirk', 'Known quirk'],
  ['before_link_date', 'Before the account was linked'],
  ['zero_amount', 'Zero amount'],
  ['other', 'Other'],
]

/** Reasons only some kinds offer (an item's dismiss action names the ones it wants). Finance never shows these. */
export const EXTRA_REASONS = [
  ['bad_fix', 'Bad GPS fix'],
  ['real_travel', 'Real travel (no flight logged)'],
  ['not_a_place', 'Not a place worth naming'],
  ['separate_places', 'They are separate places'],
  ['circle_is_right', 'The circle is right'],
  ['pin_is_right', 'The pin is right'],
  ['normal_for_me', 'Normal for me'],
  ['planned', 'Planned, I expected it'],
  ['data_wrong', 'The data is wrong'],
  ['not_sure', 'Not sure'],
]

export const SNOOZE_CHOICES = [
  ['1d', '1 day'],
  ['7d', '7 days'],
  ['next_upload', 'Until the next statement upload'],
]

const CONFIDENCE = {
  high: ['green', 'High confidence'],
  medium: ['yellow', 'Medium confidence'],
  low: ['dim', 'Low confidence'],
}

const ORDER = ['accept_api', 'accept_statement', 'confirm_category', 'set_category', 'confirm_unusual', 'edit', 'replace_entry', 'add_flight', 'edit_flight', 'not_a_flight', 'dismiss', 'snooze', 'ask_later']

const DONE = {
  add_flight: 'Added the flight',
  edit_flight: 'Added the flight',
  replace_entry: 'Replaced your entry',
  not_a_flight: 'Marked as not a flight',
  accept_api: 'Accepted the API version',
  accept_statement: 'Accepted the statement version',
  edit: 'Edited the ledger row',
  confirm_category: 'Confirmed the category',
  set_category: 'Set the category',
  confirm_unusual: 'Marked as unusual',
  remove_duplicates: 'Removed the duplicate records',
  watch_died: 'Marked as the watch dying',
  watch_off: 'Marked as the watch taken off',
  real_short: 'Kept as a real short night',
  confirm: 'Confirmed the stretch',
  rename: 'Named the stretch',
  not_a_change: 'Marked as not a change',
  name_spot: 'Named the spot',
  mark_main: 'Saved as the place itself',
  merge: 'Merged the two spots',
  keep_both: 'Kept both spots',
  rename_first: 'Renamed the spot',
  rename_second: 'Renamed the spot',
  widen: 'Widened the circle',
  shrink: 'Shrank the place',
  move_pin: 'Moved the pin',
  dismiss: 'Dismissed',
  snooze: 'Snoozed',
  ask_later: 'Moved to the bottom',
}

/** [badge variant, label] for a confidence word; unknown values read as low. */
export function confidenceBadge(c) {
  return CONFIDENCE[c] || CONFIDENCE.low
}

/** The offered actions, the suggested one first and marked, the rest in a fixed order. */
export function orderedActions(explanation) {
  const acts = (explanation && explanation.actions) || []
  const want = explanation && explanation.suggestion && explanation.suggestion.action
  const rank = (a) => (a.id === want ? -1 : ORDER.indexOf(a.id) === -1 ? ORDER.length : ORDER.indexOf(a.id))
  return acts.map((a) => ({ ...a, suggested: a.id === want })).sort((a, b) => rank(a) - rank(b))
}

/** One-tap answers (``chip`` actions, in the server's order) and every other action (suggested first). */
export function splitActions(explanation) {
  const ordered = orderedActions(explanation)
  const suggested = new Set(ordered.filter((a) => a.suggested).map((a) => a.id))
  const chips = ((explanation && explanation.actions) || []).filter((a) => a.chip).map((a) => ({ ...a, suggested: suggested.has(a.id) }))
  return { chips, rest: ordered.filter((a) => !a.chip) }
}

/** The text a note box starts with: the server's suggestion when the action carries one, else empty. */
export function suggestedNote(action) {
  return (action && action.defaults && action.defaults.note) || ''
}

/** Toast text for a finished action. */
export function doneLabel(action) {
  return DONE[action] || 'Done'
}

/** "£1,059.00" style label for the money at stake, or null when it is nothing or unknown. */
export function severityLabel(severity) {
  const v = Number(severity)
  if (!Number.isFinite(v) || v <= 0) return null
  return `£${v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** One line for the computed difference between the two rows. */
export function diffLine(diff) {
  if (!diff || (diff.amount == null && diff.days == null)) return null
  const parts = []
  if (diff.amount != null && diff.amount !== 0) {
    const pct = diff.percent == null ? '' : ` (${diff.percent > 0 ? '+' : ''}${diff.percent}%)`
    parts.push(`API amount is ${Math.abs(diff.amount).toFixed(2)} ${diff.amount < 0 ? 'smaller' : 'larger'}${pct}`)
  }
  if (diff.days != null && diff.days !== 0) {
    parts.push(`API date is ${Math.abs(diff.days)} day${Math.abs(diff.days) === 1 ? '' : 's'} ${diff.days < 0 ? 'earlier' : 'later'}`)
  } else if (diff.days === 0) {
    parts.push('same day')
  }
  return parts.join(', ')
}

/**
 * The body for POST /api/review-queue/<id>/action. Empty params and notes are left out. `expected` is the hash of the
 * explanation on screen: the server does nothing if the card has changed since.
 */
export function actionBody(action, params = {}, note = '', expected = null) {
  const clean = {}
  for (const [k, v] of Object.entries(params || {})) if (v !== '' && v != null) clean[k] = v
  return { action, params: clean, ...(note && note.trim() ? { note: note.trim() } : {}), ...(expected ? { expected } : {}) }
}

/** Edit form values to the `params` the server accepts: only the fields that differ from the ledger row. */
export function editParams(form, current) {
  const out = {}
  const amount = form.amount === '' || form.amount == null ? null : Number(form.amount)
  if (amount != null && Number.isFinite(amount) && amount !== Number(current.amount)) out.amount = amount
  if (form.timestamp && form.timestamp !== current.timestamp) out.timestamp = form.timestamp
  if (form.description != null && form.description !== (current.description || '')) out.description = form.description
  return out
}

/** Whether an action opens a small form (needs a choice) instead of running at once. */
export function needsInput(action, suggestion) {
  if (!action || !action.needs || action.needs.length === 0) return false
  if (suggestion && suggestion.action === action.id && suggestion.params && Object.keys(suggestion.params).length) return false
  return true
}

/** The newest history row that can still be undone (the server allows only that one). */
export function undoableAction(history) {
  const live = (history || []).filter((h) => !['undo', 'wake', 'auto_resolve'].includes(h.action) && !h.undone_at)
  return live.length ? live[live.length - 1] : null
}

// ── Groups and bulk apply (phase 3) ───────────────────────────────────────────────────────────────────────────────

/** The actions that can run on many items at once. Edit is not here: it changes a money row and needs its own values. */
export const BULK_ACTIONS = [
  ['accept_api', 'Accept the API version'],
  ['accept_statement', 'Accept the statement version'],
  ['dismiss', 'Dismiss'],
  ['snooze', 'Snooze'],
  ['ask_later', 'Ask me later'],
]

const TYPE_WORDS = {
  missing_in_manual: 'bank entries missing from the statement',
  missing_in_api: 'statement rows missing from the bank API',
  amount_mismatch: 'amounts that differ',
  date_mismatch: 'dates that differ',
  weak_match: 'weak matches',
}

export function bulkLabel(action) {
  const f = BULK_ACTIONS.find(([id]) => id === action)
  return f ? f[1] : action
}

/** "18 × bank entries missing from the statement · Wise GBP" */
export function groupTitle(g) {
  const words = TYPE_WORDS[g.type] || String(g.type || 'mismatches').replaceAll('_', ' ')
  return `${g.count} × ${words}${g.account ? ` · ${g.account}` : ''}`
}

/** A group has a real suggestion unless the best the server could say was "ask me later". */
export function groupSuggestion(g) {
  const s = g && g.suggestion
  return s && s.action && s.action !== 'ask_later' ? s : null
}

/** The `params` and `note` for a bulk request from the form values (an empty reason means "each item's own suggestion"). */
export function bulkParams(action, { reason = '', until = 'next_upload', note = '' } = {}) {
  if (action === 'dismiss') return { params: reason ? { reason } : {}, note: note.trim() }
  if (action === 'snooze') return { params: { until }, note: '' }
  return { params: {}, note: '' }
}

export function bulkBody(ids, action, params = {}, note = '') {
  return { item_ids: ids, action, params, ...(note && note.trim() ? { note: note.trim() } : {}) }
}

/** The rows of a preview that are ticked and can run. */
export function ticked(items, off) {
  return (items || []).filter((r) => r.ok && !off.has(r.id)).map((r) => r.id)
}

export function toggled(set, id) {
  const n = new Set(set)
  n.has(id) ? n.delete(id) : n.add(id)
  return n
}

/** What to tell the owner after a bulk run: [undo-bar text, error text or null]. */
export function bulkOutcome(action, res) {
  const done = (res.done || []).length
  const failed = res.failed || []
  const text = `${doneLabel(action)} on ${done} item${done === 1 ? '' : 's'}`
  const err = failed.length ? `${failed.length} could not be applied (${failed[0].error})` : null
  return [text, err]
}

/** Text for the result of undoing a whole batch. */
export function batchUndoText(res) {
  const n = res.undone || 0
  const bad = (res.failed || []).length
  return `Undone ${n} item${n === 1 ? '' : 's'}${bad ? `; ${bad} changed since and were left alone` : ''}`
}

// ── Rules and the Auto-handled log (phase 4) ──────────────────────────────────────────────────────────────────────

/** The "Always do this?" sentence for an offer the server made after the same decision was made by hand several times. */
export function offerLine(offer) {
  if (!offer) return null
  const what = {
    dismiss: `dismiss these${offer.params && offer.params.reason ? ` as ${offer.params.reason.replaceAll('_', ' ')}` : ''}`,
    accept_api: 'accept the API version for these',
    accept_statement: 'accept the statement version for these',
    snooze: `snooze these${offer.params && offer.params.until ? ` (${offer.params.until.replaceAll('_', ' ')})` : ''}`,
  }[offer.action] || `${offer.action} these`
  const n = offer.would_cover
  return `Always ${what}? You have done this ${offer.similar} times by hand`
    + (n ? `, and it would cover ${n} open item${n === 1 ? '' : 's'} now.` : '; nothing open now would be covered.')
}

/** The body for POST /api/review-queue/rules (and /rules/preview) from the offer and the form. */
export function ruleBody(offer, { name = '', merchantOnly = false, cap = '', noCap = false, applyNow = false } = {}) {
  const body = { group_key: offer.group_key, action: offer.action, params: offer.params || {}, apply_now: !!applyNow }
  if (name && name.trim()) body.name = name.trim()
  if (merchantOnly && offer.merchant) body.merchant = offer.merchant
  const c = cap === '' || cap == null ? NaN : Number(cap)
  body.max_severity = noCap ? null : Number.isFinite(c) && c >= 0 ? c : offer.max_severity
  return body
}

/** "up to £50 at stake" / "any amount" for a rule's money cap. */
export function capLabel(cap) {
  return cap == null ? 'any amount' : `up to £${Number(cap).toLocaleString('en-GB', { maximumFractionDigits: 2 })} at stake`
}

/** "3 hits, last 2026-12-21" */
export function hitsLabel(rule, thisYear) {
  const n = rule.hits || 0
  return `${n} hit${n === 1 ? '' : 's'}${rule.last_hit_at ? `, last ${dayLabel(rule.last_hit_at, thisYear)}` : ''}`
}

/** One line for a row of the Auto-handled log. */
export function handledLine(row) {
  const who = row.source === 'rule' ? `Rule${row.rule_name ? ` “${row.rule_name}”` : ''}` : 'The reconcile run'
  const did = { dismiss: 'dismissed', accept_api: 'accepted the API version of', accept_statement: 'accepted the statement version of',
    snooze: 'snoozed', auto_resolve: 'closed (now matched)' }[row.action] || row.action
  return `${who} ${did} this`
}

// ── Keyboard, swipe and mobile (phase 5) ──────────────────────────────────────────────────────────────────────────

/** The keys the review screen understands, for the cheat sheet. Order is the order shown. */
export const REVIEW_KEYS = [
  ['j / k', 'Next / previous item (or group)'],
  ['a', 'Do the suggested action (in Groups: review and apply to the group)'],
  ['d', 'Dismiss: pick a reason with 1 to 6'],
  ['s', 'Snooze: 1 = one day, 7 = seven days, u = until the next upload'],
  ['e', 'Edit the ledger row (asks you to confirm)'],
  ['x', 'Tick or untick the item for a bulk action'],
  ['g', 'Groups view: show the items in this group'],
  ['u', 'Undo the last action'],
  ['Esc', 'Cancel what is open'],
  ['?', 'Show or hide this list'],
]

/** True when the key press is going to a text field, so shortcuts must stay out of the way. */
export function isTyping(target) {
  if (!target) return false
  const tag = String(target.tagName || '').toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target.isContentEditable
}

/** A key press to the thing it asks for, or null. `mode` is 'dismiss' or 'snooze' while a reason is being picked. */
export function keyIntent(key, mode = null) {
  if (key === 'Escape') return 'cancel'
  if (mode === 'dismiss') {
    if (/^[1-9]$/.test(key)) return `reason:${key}`
  } else if (mode === 'snooze') {
    if (key === '1' || key === '7' || key === 'u') return `until:${key}`
  }
  const map = { j: 'next', k: 'prev', ArrowDown: 'next', ArrowUp: 'prev', a: 'apply', d: 'dismiss', s: 'snooze', e: 'edit', x: 'tick', g: 'show', u: 'undo', '?': 'help' }
  return map[key] || null
}

/** What picking `reason:3` or `until:7` means as action params, or null when the number is not on the list. */
export function modeChoice(intent, reasons = DISMISS_REASONS, untils = SNOOZE_CHOICES) {
  const [kind, k] = String(intent).split(':')
  if (kind === 'reason') {
    const r = reasons[Number(k) - 1]
    return r ? { action: 'dismiss', params: { reason: r[0] } } : null
  }
  if (kind === 'until') {
    const until = { 1: '1d', 7: '7d', u: 'next_upload' }[k]
    return until && untils.some(([v]) => v === until) ? { action: 'snooze', params: { until } } : null
  }
  return null
}

/** An item the shared card can show: it carries a stored explanation with actions (any kind, not only money mismatches). */
export function explained(item) {
  return !!(item && item.explanation && Array.isArray(item.explanation.actions))
}

/** The dismiss reasons this item offers: its dismiss action may name a shorter list (sleep overlaps have two). */
export function dismissReasons(explanation) {
  const a = ((explanation && explanation.actions) || []).find((x) => x.id === 'dismiss')
  const want = a && a.reasons
  if (!(want && want.length)) return DISMISS_REASONS
  const all = [...DISMISS_REASONS, ...EXTRA_REASONS]
  return want.map((v) => all.find(([id]) => id === v)).filter(Boolean)          // the server's order: the likeliest reason is number 1
}

/** The snooze choices this item offers (a statement-upload wake only makes sense for statement rows). */
export function snoozeChoices(explanation) {
  const a = ((explanation && explanation.actions) || []).find((x) => x.id === 'snooze')
  const want = a && a.untils
  return want && want.length ? SNOOZE_CHOICES.filter(([v]) => want.includes(v)) : SNOOZE_CHOICES
}

/**
 * What to do with an item for 'apply' (a, swipe right), 'dismiss' (d), 'swipe-left' (dismiss, or the suggestion when
 * that already is a dismiss), 'snooze' or 'edit'. The answer is { kind: 'run', action, params }, { kind: 'panel', panel }
 * (the item's own form opens, so a person still picks the reason or confirms the edit) or { kind: 'none', message }.
 */
export function itemPlan(item, intent) {
  const ex = item && item.explanation
  if (!ex) return { kind: 'none', message: 'This item has no suggested action.' }
  const sug = ex.suggestion || null
  const acts = ex.actions || []
  const has = (id) => acts.some((a) => a.id === id)
  if (intent === 'dismiss') return has('dismiss') ? { kind: 'panel', panel: 'dismiss' } : { kind: 'none', message: 'This item cannot be dismissed.' }
  if (intent === 'snooze') return has('snooze') ? { kind: 'panel', panel: 'snooze' } : { kind: 'none', message: 'This item cannot be snoozed.' }
  if (intent === 'edit') {
    if (has('set_category')) return { kind: 'panel', panel: 'set_category' }
    return has('edit') ? { kind: 'panel', panel: 'edit' } : { kind: 'none', message: 'There is nothing to edit on this item.' }
  }
  if (intent === 'swipe-left') {
    if (sug && sug.action === 'dismiss' && sug.params && Object.keys(sug.params).length) return { kind: 'run', action: 'dismiss', params: sug.params }
    return itemPlan(item, 'dismiss')
  }
  if (intent === 'apply') {
    if (!sug || !sug.action) return { kind: 'none', message: 'Nothing is suggested for this item. Press d, s or e.' }
    const a = acts.find((x) => x.id === sug.action)
    if (!a) return { kind: 'none', message: 'The suggested action is not available.' }
    if (a.id === 'edit' || a.confirm) return { kind: 'panel', panel: a.id }      // anything that changes stored data asks first
    if (needsInput(a, sug)) return { kind: 'panel', panel: a.id }
    return { kind: 'run', action: a.id, params: sug.params || {} }
  }
  return { kind: 'none', message: '' }
}

/**
 * A card's `map` ({ circles: [{latitude, longitude, radius_m, label, style}], points: [[lat, lon]] }) as TravelMap
 * props: the proposed circle is the dashed preview, the others are drawn as sub-places, and the view frames them all.
 */
export function mapView(map) {
  const circles = (map && map.circles) || []
  const proposed = circles.find((c) => c.style === 'proposed') || null
  const subPlaces = circles.filter((c) => c !== proposed)
    .map((c, i) => ({ id: i, latitude: c.latitude, longitude: c.longitude, radius_m: c.radius_m, name: c.label }))
  const points = ((map && map.points) || []).map(([latitude, longitude, name]) => (name ? { latitude, longitude, name } : { latitude, longitude }))
  // A journey's route, drawn as one line.
  const track = ((map && map.track) || []).map(([latitude, longitude]) => ({ latitude, longitude }))
  const segments = track.length > 1 ? [track] : []
  // Frame what the card is about: the proposed circle and the points, or every circle when nothing is proposed.
  const framed = proposed ? [proposed, ...circles.filter((c) => c.frame)] : circles
  const fitTo = framed.flatMap((c) => [0, 90, 180, 270].map((b) => destination(c.latitude, c.longitude, b, c.radius_m * 1.3)))
    .concat(points.concat(track).map((p) => [p.longitude, p.latitude]))
  return { subPlaces, preview: proposed, points, segments, fitTo }
}

/** Which way a finished touch drag counts as a swipe: 'right', 'left', or null (too short, or mostly vertical). */
export function swipeVerdict(dx, dy, threshold = 90) {
  if (Math.abs(dx) < threshold || Math.abs(dx) < 1.8 * Math.abs(dy)) return null
  return dx > 0 ? 'right' : 'left'
}

/** The id to focus after moving `delta` places in `ids` from `current`; starts at the first (or last) when nothing is focused. */
export function stepFocus(ids, current, delta) {
  if (!ids.length) return null
  const i = ids.indexOf(current)
  if (i === -1) return delta >= 0 ? ids[0] : ids[ids.length - 1]
  return ids[Math.max(0, Math.min(ids.length - 1, i + delta))]
}

/** Where focus goes when the focused item has gone (applied, snoozed, undone elsewhere): the item now in its place. */
export function refocus(ids, current, lastIndex) {
  if (!ids.length) return null
  if (ids.includes(current)) return current
  return ids[Math.max(0, Math.min(ids.length - 1, lastIndex))]
}
