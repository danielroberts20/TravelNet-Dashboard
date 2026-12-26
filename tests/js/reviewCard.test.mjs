import test from 'node:test'
import assert from 'node:assert/strict'
import {
  confidenceBadge, orderedActions, doneLabel, severityLabel, diffLine, actionBody, editParams, needsInput, undoableAction, suggestedNote,
} from '../../src/reviewCard.js'

const acts = ['ask_later', 'dismiss', 'edit', 'accept_statement', 'accept_api', 'snooze'].map((id) => ({ id, needs: [] }))

test('the suggested action comes first, the rest in a fixed order', () => {
  const ex = { actions: acts, suggestion: { action: 'dismiss' } }
  const ids = orderedActions(ex).map((a) => a.id)
  assert.deepEqual(ids, ['dismiss', 'accept_api', 'accept_statement', 'edit', 'snooze', 'ask_later'])
  assert.equal(orderedActions(ex)[0].suggested, true)
  assert.equal(orderedActions(ex)[1].suggested, false)
  assert.deepEqual(orderedActions(null), [])
  assert.deepEqual(orderedActions({ actions: [{ id: 'new_one' }, { id: 'edit' }], suggestion: {} }).map((a) => a.id), ['edit', 'new_one'])
})

test('confidence labels and the money label', () => {
  assert.deepEqual(confidenceBadge('high'), ['green', 'High confidence'])
  assert.deepEqual(confidenceBadge('nonsense'), ['dim', 'Low confidence'])
  assert.equal(severityLabel(1059), '£1,059.00')
  assert.equal(severityLabel(0), null)
  assert.equal(severityLabel(null), null)
  assert.equal(doneLabel('accept_api'), 'Accepted the API version')
  assert.equal(doneLabel('mystery'), 'Done')
})

test('the difference line reads in words', () => {
  assert.equal(diffLine({ amount: -2, percent: -2, days: 0 }), 'API amount is 2.00 smaller (-2%), same day')
  assert.equal(diffLine({ amount: 0, percent: 0, days: -3 }), 'API date is 3 days earlier')
  assert.equal(diffLine({ amount: 0.5, percent: 5, days: 1 }), 'API amount is 0.50 larger (+5%), API date is 1 day later')
  assert.equal(diffLine({ amount: null, days: null }), null)
  assert.equal(diffLine(null), null)
})

test('request bodies leave out empty fields', () => {
  assert.deepEqual(actionBody('dismiss', { reason: 'other', note: '' }, '  fine  '), { action: 'dismiss', params: { reason: 'other' }, note: 'fine' })
  assert.deepEqual(actionBody('ask_later'), { action: 'ask_later', params: {} })
  assert.deepEqual(actionBody('ask_later', {}, '', 'abc'), { action: 'ask_later', params: {}, expected: 'abc' })
})

test('edit sends only what changed', () => {
  const cur = { amount: -102, timestamp: '2026-08-14T10:00:00Z', description: 'Shop' }
  assert.deepEqual(editParams({ amount: '-100', timestamp: cur.timestamp, description: 'Shop' }, cur), { amount: -100 })
  assert.deepEqual(editParams({ amount: '-102', timestamp: '2026-08-15T10:00:00Z', description: 'Shop 2' }, cur),
    { timestamp: '2026-08-15T10:00:00Z', description: 'Shop 2' })
  assert.deepEqual(editParams({ amount: '', timestamp: '', description: 'Shop' }, cur), {})
  assert.deepEqual(editParams({ amount: 'abc', timestamp: '', description: 'Shop' }, cur), {})
})

test('an action opens a form only when it needs a choice the suggestion has not made', () => {
  const dismiss = { id: 'dismiss', needs: ['reason'] }
  assert.equal(needsInput(dismiss, { action: 'ask_later', params: {} }), true)
  assert.equal(needsInput(dismiss, { action: 'dismiss', params: { reason: 'zero_amount' } }), false)
  assert.equal(needsInput({ id: 'accept_api', needs: [] }, null), false)
  assert.equal(needsInput(null, null), false)
})

test('only the newest live action can be undone', () => {
  const h = [{ id: 1, action: 'snooze', undone_at: null }, { id: 2, action: 'wake' }, { id: 3, action: 'dismiss', undone_at: 'x' }]
  assert.equal(undoableAction(h).id, 1)
  assert.equal(undoableAction([{ id: 4, action: 'undo' }]), null)
  assert.equal(undoableAction(null), null)
})

test('group titles, suggestions and bulk forms', async () => {
  const m = await import('../../src/reviewCard.js')
  const g = { count: 18, type: 'missing_in_manual', account: 'Wise GBP', suggestion: { action: 'dismiss', confidence: 'high', params: { reason: 'zero_amount' } } }
  assert.equal(m.groupTitle(g), '18 × bank entries missing from the statement · Wise GBP')
  assert.equal(m.groupTitle({ count: 2, type: 'odd_type' }), '2 × odd type')
  assert.equal(m.groupSuggestion(g).action, 'dismiss')
  assert.equal(m.groupSuggestion({ suggestion: { action: 'ask_later' } }), null)
  assert.equal(m.groupSuggestion(null), null)
  assert.deepEqual(m.bulkParams('dismiss', { reason: '', note: ' x ' }), { params: {}, note: 'x' })
  assert.deepEqual(m.bulkParams('dismiss', { reason: 'other' }), { params: { reason: 'other' }, note: '' })
  assert.deepEqual(m.bulkParams('snooze', { until: '7d' }), { params: { until: '7d' }, note: '' })
  assert.deepEqual(m.bulkParams('accept_api', { reason: 'other' }), { params: {}, note: '' })
  assert.deepEqual(m.bulkBody([1, 2], 'dismiss', {}, ''), { item_ids: [1, 2], action: 'dismiss', params: {} })
  assert.equal(m.bulkLabel('snooze'), 'Snooze')
  assert.ok(!m.BULK_ACTIONS.some(([id]) => id === 'edit'))
})

test('ticked rows, toggling and outcome text', async () => {
  const m = await import('../../src/reviewCard.js')
  const rows = [{ id: 1, ok: true }, { id: 2, ok: false }, { id: 3, ok: true }]
  assert.deepEqual(m.ticked(rows, new Set([3])), [1])
  assert.deepEqual(m.ticked(null, new Set()), [])
  const s = m.toggled(new Set([1]), 2)
  assert.deepEqual([...s].sort(), [1, 2]); assert.deepEqual([...m.toggled(s, 1)], [2])
  assert.deepEqual(m.bulkOutcome('dismiss', { done: [{}, {}], failed: [] }), ['Dismissed on 2 items', null])
  assert.deepEqual(m.bulkOutcome('snooze', { done: [{}], failed: [{ error: 'closed' }] }), ['Snoozed on 1 item', '1 could not be applied (closed)'])
  assert.equal(m.batchUndoText({ undone: 3, failed: [] }), 'Undone 3 items')
  assert.equal(m.batchUndoText({ undone: 2, failed: [{}] }), 'Undone 2 items; 1 changed since and were left alone')
})

test('rule offers read in words and become request bodies', async () => {
  const m = await import('../../src/reviewCard.js')
  const offer = { group_key: 'k|a|zero_amount|-', action: 'dismiss', params: { reason: 'zero_amount' }, similar: 3, would_cover: 13, merchant: 'card check', max_severity: 50 }
  assert.equal(m.offerLine(offer), 'Always dismiss these as zero amount? You have done this 3 times by hand, and it would cover 13 open items now.')
  assert.equal(m.offerLine({ ...offer, would_cover: 1 }).endsWith('1 open item now.'), true)
  assert.match(m.offerLine({ ...offer, would_cover: 0 }), /nothing open now would be covered/)
  assert.match(m.offerLine({ ...offer, action: 'snooze', params: { until: 'next_upload' } }), /snooze these \(next upload\)/)
  assert.equal(m.offerLine(null), null)
  assert.deepEqual(m.ruleBody(offer), { group_key: offer.group_key, action: 'dismiss', params: { reason: 'zero_amount' }, apply_now: false, max_severity: 50 })
  assert.deepEqual(m.ruleBody(offer, { name: ' Zeros ', merchantOnly: true, cap: '20', applyNow: true }),
    { group_key: offer.group_key, action: 'dismiss', params: { reason: 'zero_amount' }, apply_now: true, name: 'Zeros', merchant: 'card check', max_severity: 20 })
  assert.equal(m.ruleBody(offer, { noCap: true }).max_severity, null)
  assert.equal(m.ruleBody(offer, { cap: 'abc' }).max_severity, 50)
  assert.equal('merchant' in m.ruleBody({ ...offer, merchant: null }, { merchantOnly: true }), false)
})

test('labels for caps, hits and the log', async () => {
  const m = await import('../../src/reviewCard.js')
  assert.equal(m.capLabel(null), 'any amount')
  assert.equal(m.capLabel(50), 'up to £50 at stake')
  assert.equal(m.hitsLabel({ hits: 1, last_hit_at: '2026-12-21T05:40:00Z' }, 2026), '1 hit, last Mon 21 Dec')
  assert.equal(m.hitsLabel({ hits: 0 }, 2026), '0 hits')
  assert.equal(m.handledLine({ source: 'rule', rule_name: 'Zeros', action: 'dismiss' }), 'Rule “Zeros” dismissed this')
  assert.equal(m.handledLine({ source: 'reconcile', action: 'auto_resolve' }), 'The reconcile run closed (now matched) this')
})

// ── phase 5: keys, swipe, focus ──────────────────────────────────────────────────────────────────────────────────
import {
  REVIEW_KEYS, isTyping, itemPlan, keyIntent, modeChoice, refocus, stepFocus, swipeVerdict,
} from '../../src/reviewCard.js'

const ex = (suggestion, ids = ['accept_api', 'accept_statement', 'dismiss', 'snooze', 'edit']) => ({
  explanation: { suggestion, actions: ids.map((id) => ({ id, needs: id === 'dismiss' ? ['reason'] : id === 'snooze' ? ['until'] : id === 'edit' ? ['amount'] : [] })) },
})

test('keys map to intents, and digits only count while a reason is being picked', () => {
  assert.equal(keyIntent('j'), 'next')
  assert.equal(keyIntent('ArrowUp'), 'prev')
  assert.equal(keyIntent('a'), 'apply')
  assert.equal(keyIntent('?'), 'help')
  assert.equal(keyIntent('Escape'), 'cancel')
  assert.equal(keyIntent('3'), null)
  assert.equal(keyIntent('3', 'dismiss'), 'reason:3')
  assert.equal(keyIntent('3', 'snooze'), null)
  assert.equal(keyIntent('7', 'snooze'), 'until:7')
  assert.equal(keyIntent('u', 'snooze'), 'until:u')      // while snoozing, u means "until the next upload", not undo
  assert.equal(keyIntent('u'), 'undo')
  assert.equal(keyIntent('z'), null)
  assert.ok(REVIEW_KEYS.length >= 9)
})

test('a picked number becomes the dismiss reason or snooze time, and one past the list is nothing', () => {
  assert.deepEqual(modeChoice('reason:5'), { action: 'dismiss', params: { reason: 'zero_amount' } })
  assert.equal(modeChoice('reason:9'), null)
  assert.deepEqual(modeChoice('until:7'), { action: 'snooze', params: { until: '7d' } })
  assert.deepEqual(modeChoice('until:u'), { action: 'snooze', params: { until: 'next_upload' } })
  assert.equal(modeChoice('apply'), null)
})

test('shortcuts stay out of text fields', () => {
  assert.equal(isTyping({ tagName: 'input' }), true)
  assert.equal(isTyping({ tagName: 'SELECT' }), true)
  assert.equal(isTyping({ tagName: 'DIV', isContentEditable: true }), true)
  assert.equal(isTyping({ tagName: 'DIV' }), false)
  assert.equal(isTyping(null), false)
})

test('apply does the suggestion, but opens the form when a person still has to choose or confirm', () => {
  const api = { id: 1, ...ex({ action: 'accept_api', params: {} }) }
  assert.deepEqual(itemPlan(api, 'apply'), { kind: 'run', action: 'accept_api', params: {} })
  const dis = { id: 2, ...ex({ action: 'dismiss', params: { reason: 'zero_amount' } }) }
  assert.deepEqual(itemPlan(dis, 'apply'), { kind: 'run', action: 'dismiss', params: { reason: 'zero_amount' } })
  const bare = { id: 3, ...ex({ action: 'dismiss', params: {} }) }
  assert.deepEqual(itemPlan(bare, 'apply'), { kind: 'panel', panel: 'dismiss' })
  const edit = { id: 4, ...ex({ action: 'edit', params: { amount: 5 } }) }
  assert.deepEqual(itemPlan(edit, 'apply'), { kind: 'panel', panel: 'edit' })      // never edits the ledger without the confirm form
  assert.equal(itemPlan({ id: 5, ...ex(null) }, 'apply').kind, 'none')
  assert.equal(itemPlan({ id: 6 }, 'apply').kind, 'none')
})

test('d, s and e always open the item\'s own form; swipe left dismisses only when that is already the suggestion', () => {
  const api = { id: 1, ...ex({ action: 'accept_api', params: {} }) }
  assert.deepEqual(itemPlan(api, 'dismiss'), { kind: 'panel', panel: 'dismiss' })
  assert.deepEqual(itemPlan(api, 'snooze'), { kind: 'panel', panel: 'snooze' })
  assert.deepEqual(itemPlan(api, 'edit'), { kind: 'panel', panel: 'edit' })
  assert.deepEqual(itemPlan(api, 'swipe-left'), { kind: 'panel', panel: 'dismiss' })
  const dis = { id: 2, ...ex({ action: 'dismiss', params: { reason: 'zero_amount' } }) }
  assert.deepEqual(itemPlan(dis, 'swipe-left'), { kind: 'run', action: 'dismiss', params: { reason: 'zero_amount' } })
  const noEdit = { id: 3, ...ex({ action: 'accept_api', params: {} }, ['accept_api', 'dismiss']) }
  assert.equal(itemPlan(noEdit, 'edit').kind, 'none')
  assert.equal(itemPlan(noEdit, 'snooze').kind, 'none')
})

test('a swipe needs to be long and mostly sideways', () => {
  assert.equal(swipeVerdict(120, 10), 'right')
  assert.equal(swipeVerdict(-120, -20), 'left')
  assert.equal(swipeVerdict(60, 0), null)
  assert.equal(swipeVerdict(120, 100), null)          // a diagonal scroll is not a swipe
  assert.equal(swipeVerdict(-89, 0), null)
})

test('focus moves within the list and lands on the next item when its own has gone', () => {
  const ids = [10, 11, 12]
  assert.equal(stepFocus(ids, null, 1), 10)
  assert.equal(stepFocus(ids, null, -1), 12)
  assert.equal(stepFocus(ids, 10, -1), 10)
  assert.equal(stepFocus(ids, 12, 1), 12)
  assert.equal(stepFocus(ids, 11, 1), 12)
  assert.equal(stepFocus([], 11, 1), null)
  assert.equal(refocus([10, 12], 11, 1), 12)          // 11 was applied: the item now at its place
  assert.equal(refocus([10], 11, 5), 10)
  assert.equal(refocus([10, 11], 11, 0), 11)
  assert.equal(refocus([], 11, 0), null)
})

// ── phase 6: other kinds share the card ───────────────────────────────────────────────────────────────────────────
import { dismissReasons, explained, snoozeChoices } from '../../src/reviewCard.js'

const sleepEx = {
  actions: [
    { id: 'remove_duplicates', label: 'Remove 1 duplicate record', confirm: true, needs: [] },
    { id: 'dismiss', needs: ['reason'], reasons: ['known_quirk', 'other'] },
    { id: 'snooze', needs: ['until'], untils: ['1d', '7d'] },
    { id: 'ask_later', needs: [] },
  ],
  suggestion: { action: 'remove_duplicates', confidence: 'high', params: {} },
}

test('any item with a stored explanation and actions uses the shared card, whatever its kind', () => {
  assert.equal(explained({ kind: 'sleep_overlap', explanation: sleepEx }), true)
  assert.equal(explained({ kind: 'hr_spike', explanation: null }), false)
  assert.equal(explained({ kind: 'x', explanation: { headline: 'no actions' } }), false)
  assert.equal(explained(null), false)
})

test('a kind can offer shorter dismiss and snooze lists, and a number outside them picks nothing', () => {
  assert.deepEqual(dismissReasons(sleepEx).map(([v]) => v), ['known_quirk', 'other'])
  assert.deepEqual(snoozeChoices(sleepEx).map(([v]) => v), ['1d', '7d'])
  assert.equal(dismissReasons({ actions: [{ id: 'dismiss' }] }).length, 6)       // finance default
  assert.equal(snoozeChoices(null).length, 3)
  const reasons = dismissReasons(sleepEx)
  const untils = snoozeChoices(sleepEx)
  assert.deepEqual(modeChoice('reason:2', reasons, untils), { action: 'dismiss', params: { reason: 'other' } })
  assert.equal(modeChoice('reason:3', reasons, untils), null)
  assert.deepEqual(modeChoice('until:7', reasons, untils), { action: 'snooze', params: { until: '7d' } })
  assert.equal(modeChoice('until:u', reasons, untils), null)                       // no "next upload" for sleep
})

test('an action that deletes stored data always opens its confirm step from a key or a swipe', () => {
  const item = { id: 9, explanation: sleepEx }
  assert.deepEqual(itemPlan(item, 'apply'), { kind: 'panel', panel: 'remove_duplicates' })
  assert.deepEqual(itemPlan(item, 'swipe-left'), { kind: 'panel', panel: 'dismiss' })
  assert.equal(itemPlan(item, 'edit').kind, 'none')
  assert.equal(doneLabel('remove_duplicates'), 'Removed the duplicate records')
})

// ── phase 6b: location kinds ─────────────────────────────────────────────────────────────────────────────────────
test('location items offer their own dismiss reasons, finance never sees them, and the digits map to them', () => {
  const jump = { actions: [{ id: 'dismiss', reasons: ['bad_fix', 'real_travel', 'other'] }, { id: 'snooze', untils: ['1d', '7d'] }] }
  const reasons = dismissReasons(jump)
  assert.deepEqual(reasons.map(([v]) => v), ['bad_fix', 'real_travel', 'other'])       // the order the server lists them
  assert.deepEqual(dismissReasons({ actions: [{ id: 'dismiss' }] }).map(([v]) => v).includes('bad_fix'), false)
  const pick = modeChoice(`reason:${reasons.findIndex(([v]) => v === 'bad_fix') + 1}`, reasons, snoozeChoices(jump))
  assert.deepEqual(pick, { action: 'dismiss', params: { reason: 'bad_fix' } })
})

// ── phase 6c: category check ─────────────────────────────────────────────────────────────────────────────────────
test('category items: labels, the e key opens the category picker, a suggested category runs from a, confirm runs directly', () => {
  assert.equal(doneLabel('confirm_category'), 'Confirmed the category')
  assert.equal(doneLabel('set_category'), 'Set the category')
  const acts = [{ id: 'confirm_category', needs: [] }, { id: 'set_category', needs: ['category', 'sub_category'] }, { id: 'dismiss' }]
  const sure = { explanation: { actions: acts, suggestion: { action: 'confirm_category', params: {} } } }
  assert.deepEqual(itemPlan(sure, 'apply'), { kind: 'run', action: 'confirm_category', params: {} })
  assert.deepEqual(itemPlan(sure, 'edit'), { kind: 'panel', panel: 'set_category' })
  const params = { category: 'Groceries', sub_category: 'Supermarket' }
  const hint = { explanation: { actions: acts, suggestion: { action: 'set_category', params } } }
  assert.deepEqual(itemPlan(hint, 'apply'), { kind: 'run', action: 'set_category', params })
  const unsure = { explanation: { actions: acts, suggestion: { action: 'set_category', params: {} } } }
  assert.deepEqual(itemPlan(unsure, 'apply'), { kind: 'panel', panel: 'set_category' })
  assert.deepEqual(orderedActions(sure.explanation).map((a) => a.id), ['confirm_category', 'set_category', 'dismiss'])
  assert.deepEqual(dismissReasons({ actions: [{ id: 'dismiss', reasons: ['not_sure', 'other'] }] }).map(([v]) => v), ['not_sure', 'other'])
})

test('a note box starts from the suggestion only when the action carries one', () => {
  assert.equal(suggestedNote({ defaults: { note: 'Probably the lantern walk.' } }), 'Probably the lantern walk.')
  assert.equal(suggestedNote({ defaults: {} }), '')
  assert.equal(suggestedNote(undefined), '')
})
