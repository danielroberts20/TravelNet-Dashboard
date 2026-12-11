// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { dateChange, dateConsequence, dateProblem, dayView, formVisible } from '../../src/dayView.js'

const entry = { local_date: '2026-11-26', covers_start: '2026-11-26', covers_end: '2026-11-26' }

test('a day with an entry is completed and opens without the write form', () => {
  const v = dayView({ date: 'x', entries: [{}] }, { entries: [{ id: 'a' }], locked: false })
  assert.deepEqual(v, { loaded: true, completed: true, locked: false })
  assert.equal(formVisible(v, false), false)
  assert.equal(formVisible(v, true), true)            // "Write another entry" was pressed
})

test('a day without entries shows the form once loaded, and never before', () => {
  assert.equal(formVisible(dayView({ date: 'x', entries: [] }, null), false), false)
  assert.equal(formVisible(dayView({ date: 'x' }, { entries: [], locked: false }), false), true)
})

test('a locked day never shows the form, even when asked', () => {
  assert.equal(formVisible(dayView({ date: 'x' }, { entries: [], locked: true }), true), false)
  assert.equal(formVisible(dayView({ date: 'x' }, { entries: [{}], locked: true }), true), false)
})

test('the loaded detail wins over the card for the lock and the entries', () => {
  assert.equal(dayView({ locked: true, entries: [{}] }, { locked: false, entries: [] }).completed, false)
  assert.equal(dayView({ locked: true }, { entries: [] }).locked, true)       // detail without the flag: use the card
  assert.equal(dayView({ date: 'only a date' }, null).completed, false)
})

test('only changed dates are sent', () => {
  assert.equal(dateChange(entry, '2026-11-26', '2026-11-26'), null)
  assert.deepEqual(dateChange(entry, '2026-11-24', '2026-11-24'), { covers_start: '2026-11-24', covers_end: '2026-11-24' })
  assert.equal(dateChange({ local_date: '2026-11-26' }, '2026-11-26', '2026-11-26'), null)   // no covers_* stored
})

test('problems are named before anything is sent', () => {
  assert.match(dateProblem(entry, '', '2026-11-24'), /both dates/)
  assert.match(dateProblem(entry, '2026-11-25', '2026-11-24'), /before the first/)
  assert.match(dateProblem(entry, '2026-11-25', '2026-11-27'), /after the day it was written \(2026-11-26\)/)
  assert.match(dateProblem(entry, '2026-11-01', '2026-11-26'), /at most 14/)
  assert.equal(dateProblem(entry, '2026-11-13', '2026-11-26'), null)           // exactly 14 days
  assert.equal(dateProblem(entry, '2026-11-24', '2026-11-24'), null)
})

test('the consequence says whether it counts as written at the time', () => {
  assert.equal(dateConsequence(entry, '2026-11-26', '2026-11-26'), 'Counts as written at the time.')
  assert.match(dateConsequence(entry, '2026-11-25', '2026-11-25'), /written 1 day after the last of them\.$/)
  assert.match(dateConsequence(entry, '2026-11-20', '2026-11-26'), /^A catch-up entry, written on the last of those days\.$/)
  assert.match(dateConsequence(entry, '2026-11-20', '2026-11-20'), /6 days after.*weak entry/)
  assert.doesNotMatch(dateConsequence(entry, '2026-11-20', '2026-11-26'), /weak/)           // multi-day is not weak
})
