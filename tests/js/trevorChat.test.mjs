// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STORAGE_KEY, STARTERS, cleanMessages, historyForApi, replyMessage, retryFrom, workSummary, loadMessages, saveMessages,
  clampCreativity, loadCreativity, elapsedLabel, chatError, toolLabel,
} from '../../src/trevorChat.js'

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init))
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }
}

const reply = { role: 'assistant', content: 'Spending peaked in week 3.', steps: [{ tool: 'create_figure', what: 'bar', result: '8 points' },
  { tool: 'query_db', what: 'SELECT', result: '8 rows' }], sources: [{ kind: 'doc', title: 'Jobs', url: 'https://d.example/j' }],
  figures: [{ type: 'bar', points: [{ x: 'a', y: 1 }] }] }

test('four fixed starters', () => {
  assert.equal(STARTERS.length, 4)
  assert.ok(STARTERS.every(s => s.label && s.hint))
})

test('messages are cleaned: unknown roles, empty questions and bad parts are dropped', () => {
  const ms = cleanMessages([{ role: 'system', content: 'x' }, { role: 'user', content: '  ' }, { role: 'user', content: 'Hi' },
    { role: 'assistant', content: 'Hello', steps: 'no', sources: [null, { kind: 'doc' }], figures: [{ points: 3 }] }, null])
  assert.deepEqual(ms, [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello', steps: [], sources: [{ kind: 'doc' }], figures: [] }])
})

test('history sent to Trevor is role and text only, the latest N', () => {
  const ms = [{ role: 'user', content: 'q' }, reply]
  assert.deepEqual(historyForApi(ms), [{ role: 'user', content: 'q' }, { role: 'assistant', content: reply.content }])
  const many = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }))
  const h = historyForApi(many, 20)
  assert.equal(h.length, 20)
  assert.equal(h.at(-1).content, 'm29')
})

test('reply message from the server, including an older server or the demo without the new fields', () => {
  assert.deepEqual(replyMessage({ response: 'A', steps: reply.steps, sources: reply.sources, figures: reply.figures }),
    { role: 'assistant', content: 'A', steps: reply.steps, sources: reply.sources, figures: reply.figures })
  assert.deepEqual(replyMessage({ reply: 'B' }), { role: 'assistant', content: 'B', steps: [], sources: [], figures: [] })
})

test('retry drops the last reply and gives back its question', () => {
  const r = retryFrom([{ role: 'user', content: 'q1' }, reply, { role: 'user', content: 'q2' }, { ...reply, content: 'r2' }])
  assert.equal(r.question, 'q2')
  assert.equal(r.messages.length, 2)
  assert.equal(retryFrom([{ role: 'user', content: 'only' }]).question, 'only')   // a failed send left no reply
  assert.equal(retryFrom([]), null)
})

test('work summary counts lookups, charts and sources', () => {
  assert.equal(workSummary(reply), '1 lookup · 1 chart · 1 source')
  assert.equal(workSummary({ role: 'assistant', content: 'x', steps: [], sources: [], figures: [] }), null)
  assert.equal(workSummary({ role: 'user', content: 'x' }), null)
})

test('the conversation round-trips through tab storage; empty clears it; junk reads as empty', () => {
  const s = fakeStorage()
  saveMessages(s, [{ role: 'user', content: 'q' }, reply])
  assert.deepEqual(loadMessages(s), cleanMessages([{ role: 'user', content: 'q' }, reply]))
  saveMessages(s, [])
  assert.equal(s.m.has(STORAGE_KEY), false)
  assert.deepEqual(loadMessages(fakeStorage({ [STORAGE_KEY]: '{not json' })), [])
  assert.deepEqual(loadMessages(null), [])
})

test('creativity is 0-10, default 5', () => {
  assert.equal(clampCreativity(12), 10)
  assert.equal(clampCreativity(-3), 0)
  assert.equal(clampCreativity('7'), 7)
  assert.equal(clampCreativity('x'), 5)
  assert.equal(loadCreativity(fakeStorage()), 5)
  assert.equal(loadCreativity(fakeStorage({ 'trevor-creativity': '3' })), 3)
})

test('elapsed label, error reading and tool names', () => {
  assert.equal(elapsedLabel(12_400), '12 s')
  assert.equal(elapsedLabel(65_000), '1 min 05 s')
  assert.deepEqual(chatError(503, { detail: { error: 'compute_warming_up' } }), { warming: true, message: null })
  assert.equal(chatError(500, { error: 'boom' }).message, 'boom')
  assert.equal(chatError(502, null).message, 'Trevor answered with HTTP 502')
  assert.equal(toolLabel('search_photos'), 'Photo search')
  assert.equal(toolLabel('new_tool'), 'new_tool')
})
