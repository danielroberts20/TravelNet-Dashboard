// Pure helpers for the Review inbox (kept free of React so node:test can run them). The server sends each card's actions
// and the fields they ask for (review_inbox.py), so nothing here knows the kinds of card.

/** The address of the list from the page's own address. Filters live in the address so a link can open a filtered view. */
export function readFilters(search) {
  const get = (k) => search.get(k) || ''
  const area = ['finance', 'location', 'health'].includes(get('area')) ? get('area') : 'all'
  const view = ['open', 'snoozed', 'recent', 'auto', 'rules'].includes(get('view')) ? get('view') : 'open'
  const shown = (view === 'auto' || view === 'rules') && !['all', 'finance'].includes(area) ? 'open' : view
  return { area, view: shown, kind: get('kind'), item: /^\d{1,11}$/.test(get('item')) ? get('item') : '', grouped: get('grouped') === '1' }
}

export function listUrl({ area, view, kind, item }) {
  const q = new URLSearchParams({ area, view: view === 'snoozed' ? 'snoozed' : 'open' })
  if (kind) q.set('kind', kind)
  if (item) q.set('item', item)
  return `/api/v1/review?${q}`
}

/** The page address for a set of filters; defaults are left out. */
export function filterSearch({ area = 'all', view = 'open', kind = '', item = '', grouped = false }) {
  const q = {}
  if (area !== 'all') q.area = area
  if (view !== 'open') q.view = view
  if (kind) q.kind = kind
  if (item) q.item = item
  if (grouped) q.grouped = '1'
  return q
}

export function startValues(fields) {
  return Object.fromEntries((fields || []).map((f) => [f.key, f.type === 'choices' ? [...(f.value || [])] : f.value ?? '']))
}

/** The options of a field: its own, or the set chosen by the field it depends on. */
export function fieldOptions(field, values) {
  if (field.options_by) return (field.option_sets || {})[values[field.options_by]] || []
  return field.options || []
}

const empty = (v) => v === '' || v == null || (Array.isArray(v) && v.length === 0)
const numeric = (f) => f.type === 'number' || f.type === 'decimal'

/** What one field sends: undefined when it is left out. */
function sent(field, raw) {
  if (empty(raw)) return undefined
  const v = numeric(field) ? Number(raw) : typeof raw === 'string' ? raw.trim() : raw
  if (v === '' || (numeric(field) && !Number.isFinite(v))) return undefined
  if (field.current != null && (numeric(field) ? v === Number(field.current) : v === field.current)) return undefined
  return v
}

/** Whether the form can be sent: every required field filled and valid, and an edit changes something. */
export function ready(fields, values) {
  for (const f of fields || []) {
    const v = values[f.key]
    if (f.required && sent(f, v) === undefined && f.current == null) return false
    if (f.type === 'choices' && f.min_choices && (v || []).length < f.min_choices) return false
    if (f.type === 'choice' && f.options_by && !fieldOptions(f, values).some((o) => o.value === v)) return false
    if (f.pattern && !empty(v) && !new RegExp(`^(?:${f.pattern})$`).test(String(v).trim())) return false
  }
  const edits = (fields || []).filter((f) => f.current != null)
  return edits.length === 0 || edits.some((f) => sent(f, values[f.key]) !== undefined)
}

/** The body to POST: the action's own body with each field's value in `params`, or as the top-level note. */
export function postBody(action, values = null) {
  const body = { ...action.body }
  if (!values) return body
  const params = { ...(body.params || {}) }
  for (const f of action.fields || []) {
    const v = sent(f, values[f.key])
    if (f.in === 'note') { if (v !== undefined) body.note = v }
    else if (v === undefined) delete params[f.key]
    else params[f.key] = v
  }
  return body.params === undefined && !Object.keys(params).length ? body : { ...body, params }
}

export const findAction = (card, id) => (card?.actions || []).find((a) => a.id === id) || null

/**
 * What a key or a swipe does with a card: { kind: 'run', action } posts it, { kind: 'form', action } opens its sheet (a
 * person still picks the reason or confirms), { kind: 'none', message } says why not. Nothing that changes a record
 * runs from a key or a swipe alone.
 */
export function plan(card, intent) {
  const none = (message) => ({ kind: 'none', message })
  const sug = card?.suggestion?.action
  const form = (id, message) => {
    const action = findAction(card, id)
    return action ? { kind: 'form', action } : none(message)
  }
  if (intent === 'dismiss') {
    const action = findAction(card, 'dismiss')
    if (!action) return none('This card cannot be dismissed.')
    return action.fields.length ? { kind: 'form', action } : { kind: 'run', action }
  }
  if (intent === 'snooze') return form('snooze', 'This card cannot be snoozed.')
  if (intent === 'edit') return findAction(card, 'set_category') ? form('set_category') : form('edit', 'There is nothing to edit on this card.')
  if (intent === 'swipe-left') {
    const action = findAction(card, 'dismiss')
    return sug === 'dismiss' && action?.direct && action.fields.length ? { kind: 'run', action } : plan(card, 'dismiss')
  }
  if (intent === 'apply') {
    if (!sug) return none('Nothing is suggested for this card. Press d, s or e.')
    const action = findAction(card, sug)
    if (!action) return none('The suggested action is not available.')
    return action.direct && !action.confirm && action.id !== 'edit' ? { kind: 'run', action } : { kind: 'form', action }
  }
  return none('')
}

/** A number (or u) pressed in an open dismiss or snooze sheet: the value it picks, or null. */
export function keyPick(action, key) {
  const field = action?.fields?.[0]
  if (!field) return null
  if (action.id === 'dismiss' && /^[1-9]$/.test(key)) return field.options[Number(key) - 1]?.value ?? null
  if (action.id === 'snooze') {
    const until = { 1: '1d', 7: '7d', u: 'next_upload' }[key]
    return field.options.some((o) => o.value === until) ? until : null
  }
  return null
}

/** How a card's buttons are laid out: one-tap answers, the main choices, and the ways of putting it off. */
export function actionRows(card) {
  const all = card.actions || []
  const chips = all.filter((a) => a.chip)
  const rest = all.filter((a) => !a.chip)
  const later = ['dismiss', 'snooze', 'ask_later']
  const main = rest.filter((a) => a.suggested || !later.includes(a.id))
  return { chips, main, later: rest.filter((a) => !main.includes(a)) }
}
