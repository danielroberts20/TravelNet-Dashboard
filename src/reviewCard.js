// Pure helpers for the review card (kept free of React so node:test can run them).

export const DISMISS_REASONS = [
  ['fee_folded', 'Fee folded into another row'],
  ['bank_rounding', 'Bank rounding'],
  ['known_quirk', 'Known quirk'],
  ['before_link_date', 'Before the account was linked'],
  ['zero_amount', 'Zero amount'],
  ['other', 'Other'],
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

const ORDER = ['accept_api', 'accept_statement', 'edit', 'dismiss', 'snooze', 'ask_later']

const DONE = {
  accept_api: 'Accepted the API version',
  accept_statement: 'Accepted the statement version',
  edit: 'Edited the ledger row',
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

/** The body for POST /api/review-queue/<id>/action. Empty params and notes are left out. */
export function actionBody(action, params = {}, note = '') {
  const clean = {}
  for (const [k, v] of Object.entries(params || {})) if (v !== '' && v != null) clean[k] = v
  return { action, params: clean, ...(note && note.trim() ? { note: note.trim() } : {}) }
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
