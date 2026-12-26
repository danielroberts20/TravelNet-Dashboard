import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recentUndoText, recentUrl, undoPath } from '../../src/recentActions.js'

test('each kind of entry has its own undo address', () => {
  assert.equal(undoPath({ kind: 'action', id: 7 }), '/api/review-queue/actions/7/undo')
  assert.equal(undoPath({ kind: 'batch', id: 'abc123' }), '/api/review-queue/bulk/abc123/undo')
  assert.equal(undoPath({ kind: 'category', id: 3 }), '/api/review-queue/category-answers/3/undo')
  assert.equal(recentUrl('health', 40), '/api/review-queue/recent?domain=health&limit=40')
})

test('what is said after an undo', () => {
  assert.deepEqual(recentUndoText({ kind: 'action' }, {}), ['Undone', false])
  assert.deepEqual(recentUndoText({ kind: 'action', rule: 'Dismiss: invented' }, {}), ['Undone. The rule is still on for new cards.', false])
  assert.deepEqual(recentUndoText({ kind: 'batch' }, { undone: 2, failed: [] }), ['Undone 2 items', false])
  assert.deepEqual(recentUndoText({ kind: 'batch' }, { undone: 1, failed: [{}] }), ['Undone 1 item; 1 changed since and were left alone', true])
})
