// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { dayNavKey, dayPosition, neighbourDay } from '../../src/journalNav.js'

const days = ['2026-11-01', '2026-11-02', '2026-11-05'].map(date => ({ date }))
const ev = (key, target = { tagName: 'DIV' }, extra = {}) =>
  ({ key, target, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, defaultPrevented: false, ...extra })

test('neighbours follow the list on screen, with no wrap at the ends', () => {
  assert.equal(neighbourDay(days, '2026-11-02', -1).date, '2026-11-01')
  assert.equal(neighbourDay(days, '2026-11-02', 1).date, '2026-11-05')   // a filtered list skips missing days
  assert.equal(neighbourDay(days, '2026-11-01', -1), null)
  assert.equal(neighbourDay(days, '2026-11-05', 1), null)
  assert.equal(neighbourDay(days, '2026-10-30', 1), null)               // not in the list
  assert.equal(neighbourDay(null, '2026-11-01', 1), null)
})

test('position for the counter', () => {
  assert.deepEqual(dayPosition(days, '2026-11-05'), { index: 2, total: 3 })
  assert.deepEqual(dayPosition(days, 'x'), { index: -1, total: 3 })
  assert.deepEqual(dayPosition([], 'x'), { index: -1, total: 0 })
})

test('arrow keys move between days', () => {
  assert.equal(dayNavKey(ev('ArrowLeft')), 'prev')
  assert.equal(dayNavKey(ev('ArrowRight')), 'next')
  assert.equal(dayNavKey(ev('ArrowRight', { tagName: 'BUTTON' })), 'next')
  assert.equal(dayNavKey(ev('ArrowUp')), null)
  assert.equal(dayNavKey(ev('Escape')), null)
})

test('left alone while typing, with modifiers, or when the lightbox already took the key', () => {
  assert.equal(dayNavKey(ev('ArrowLeft', { tagName: 'TEXTAREA' })), null)
  assert.equal(dayNavKey(ev('ArrowRight', { tagName: 'INPUT' })), null)
  assert.equal(dayNavKey(ev('ArrowRight', { tagName: 'DIV', isContentEditable: true })), null)
  for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) assert.equal(dayNavKey(ev('ArrowRight', undefined, { [mod]: true })), null)
  assert.equal(dayNavKey(ev('ArrowRight', undefined, { defaultPrevented: true })), null)
  assert.equal(dayNavKey(null), null)
})

test('left alone while the day map has focus (arrows pan it)', () => {
  const inMap = { tagName: 'CANVAS', closest: sel => (sel === '.maplibregl-map' ? {} : null) }
  const elsewhere = { tagName: 'BUTTON', closest: () => null }
  assert.equal(dayNavKey(ev('ArrowLeft', inMap)), null)
  assert.equal(dayNavKey(ev('ArrowLeft', elsewhere)), 'prev')
})
