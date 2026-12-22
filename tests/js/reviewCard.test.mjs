import test from 'node:test'
import assert from 'node:assert/strict'
import {
  confidenceBadge, orderedActions, doneLabel, severityLabel, diffLine, actionBody, editParams, needsInput, undoableAction,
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
  assert.equal(m.hitsLabel({ hits: 1, last_hit_at: '2026-12-21T05:40:00Z' }), '1 hit, last 2026-12-21')
  assert.equal(m.hitsLabel({ hits: 0 }), '0 hits')
  assert.equal(m.handledLine({ source: 'rule', rule_name: 'Zeros', action: 'dismiss' }), 'Rule “Zeros” dismissed this')
  assert.equal(m.handledLine({ source: 'reconcile', action: 'auto_resolve' }), 'The reconcile run closed (now matched) this')
})
