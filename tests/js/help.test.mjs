// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { HELP_MAX, HELP_STARTERS, HELP_STORAGE_KEY, cleanSources, historyFor, validQuestion, cleanTurns, loadTurns, saveTurns, retryTurn, asDocSources } from '../../src/help.js'

test('questions must be 1 to HELP_MAX characters after trimming', () => {
  assert.equal(validQuestion('How do backups work?'), true)
  assert.equal(validQuestion('   '), false)
  assert.equal(validQuestion(undefined), false)
  assert.equal(validQuestion('x'.repeat(HELP_MAX)), true)
  assert.equal(validQuestion('x'.repeat(HELP_MAX + 1)), false)
})

test('sources keep http(s) links once each, with a title', () => {
  const out = cleanSources([
    { title: 'Jobs', url: 'https://docs.example.test/jobs/#backups' },
    { title: 'Jobs again', url: 'https://docs.example.test/jobs/#backups' },
    { title: 'Bad', url: 'javascript:alert(1)' },
    { url: 'https://docs.example.test/privacy/' },
    null,
  ])
  assert.deepEqual(out, [
    { title: 'Jobs', url: 'https://docs.example.test/jobs/#backups' },
    { title: 'https://docs.example.test/privacy/', url: 'https://docs.example.test/privacy/' },
  ])
  assert.deepEqual(cleanSources(undefined), [])
})

test('history keeps the last user and assistant turns only', () => {
  const turns = [{ role: 'system', content: 'x' }, ...Array.from({ length: 12 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user', content: `t${i}`, sources: [] }))]
  const h = historyFor(turns)
  assert.equal(h.length, 10)
  assert.deepEqual(h[0], { role: 'user', content: 't2' })
  assert.ok(h.every(t => !('sources' in t)))
})

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init))
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }
}

test('four starters about how the system works', () => {
  assert.equal(HELP_STARTERS.length, 4)
  assert.ok(HELP_STARTERS.every(validQuestion))
})

test('turns are cleaned, kept in the tab, and cleared when empty', () => {
  const turns = [{ role: 'user', content: 'Backups?' }, { role: 'assistant', content: 'Nightly.', sources: [{ title: 'Jobs', url: 'https://d.example/j' }, { url: 'ftp://x' }] },
                 { role: 'system', content: 'x' }, { role: 'user', content: ' ' }]
  assert.deepEqual(cleanTurns(turns), [{ role: 'user', content: 'Backups?' }, { role: 'assistant', content: 'Nightly.', sources: [{ title: 'Jobs', url: 'https://d.example/j' }] }])
  const s = fakeStorage()
  saveTurns(s, turns)
  assert.deepEqual(loadTurns(s), cleanTurns(turns))
  saveTurns(s, [])
  assert.equal(s.m.has(HELP_STORAGE_KEY), false)
  assert.deepEqual(loadTurns(fakeStorage({ [HELP_STORAGE_KEY]: 'nope' })), [])
})

test('retry gives back the last question; doc sources take the shared shape', () => {
  const r = retryTurn([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b', sources: [] }])
  assert.deepEqual(r, { turns: [], question: 'a' })
  assert.equal(retryTurn([]), null)
  assert.deepEqual(asDocSources([{ title: 'P', url: 'https://d.example/p' }]), [{ kind: 'doc', title: 'P', url: 'https://d.example/p' }])
})
