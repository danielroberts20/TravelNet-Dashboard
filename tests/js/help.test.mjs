// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { HELP_MAX, cleanSources, historyFor, validQuestion } from '../../src/help.js'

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
