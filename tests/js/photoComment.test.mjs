// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { COMMENT_MAX, attachLightboxKeys, commentForm, isTypingTarget, keyAction } from '../../src/photoComment.js'

const ev = (key, target = { tagName: 'DIV' }, extra = {}) => ({ key, target, altKey: false, ctrlKey: false, metaKey: false, ...extra })

test('typing targets', () => {
  assert.equal(isTypingTarget({ tagName: 'textarea' }), true)
  assert.equal(isTypingTarget({ tagName: 'INPUT' }), true)
  assert.equal(isTypingTarget({ tagName: 'SELECT' }), true)
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true)
  assert.equal(isTypingTarget({ tagName: 'BUTTON' }), false)
  assert.equal(isTypingTarget({ tagName: 'DIV' }), false)
  assert.equal(isTypingTarget(null), false)
})

test('arrow keys move between photos, Escape closes', () => {
  assert.equal(keyAction(ev('ArrowRight')), 'next')
  assert.equal(keyAction(ev('ArrowLeft')), 'prev')
  assert.equal(keyAction(ev('Escape')), 'close')
  assert.equal(keyAction(ev('a')), null)
  assert.equal(keyAction(ev('ArrowRight', { tagName: 'BUTTON' })), 'next')           // a focused button must not block it
  assert.equal(keyAction(ev('ArrowRight', { tagName: 'CANVAS' })), 'next')           // nor a focused map
})

test('arrow keys are left alone while typing a comment; Escape only leaves the field', () => {
  const ta = { tagName: 'TEXTAREA' }
  assert.equal(keyAction(ev('ArrowLeft', ta)), null)
  assert.equal(keyAction(ev('ArrowRight', ta)), null)
  assert.equal(keyAction(ev('Escape', ta)), 'blur')
})

test('modified arrows (alt/ctrl/cmd) are not hijacked', () => {
  for (const mod of ['altKey', 'ctrlKey', 'metaKey']) assert.equal(keyAction(ev('ArrowRight', undefined, { [mod]: true })), null)
})

test('attachLightboxKeys listens in the CAPTURE phase, calls the right handler and stops the event', () => {
  const added = []
  const removed = []
  const target = {
    addEventListener: (type, fn, capture) => added.push({ type, fn, capture }),
    removeEventListener: (type, fn, capture) => removed.push({ type, fn, capture }),
  }
  const calls = []
  const off = attachLightboxKeys(target, { onPrev: () => calls.push('prev'), onNext: () => calls.push('next'),
    onClose: () => calls.push('close'), onBlur: (el) => calls.push('blur:' + el.tagName) })
  assert.equal(added.length, 1)
  assert.deepEqual([added[0].type, added[0].capture], ['keydown', true])
  const fire = (e) => { e.defaultPrevented = false; e.preventDefault = () => { e.defaultPrevented = true }
    e.stopPropagation = () => { e.stopped = true }; added[0].fn(e); return e }
  const right = fire(ev('ArrowRight'))
  assert.equal(right.defaultPrevented && right.stopped, true)
  fire(ev('ArrowLeft')); fire(ev('Escape')); fire(ev('Escape', { tagName: 'TEXTAREA' }))
  const other = fire(ev('x'))
  assert.equal(Boolean(other.defaultPrevented || other.stopped), false)
  assert.deepEqual(calls, ['next', 'prev', 'close', 'blur:TEXTAREA'])
  off()
  assert.deepEqual([removed[0].type, removed[0].fn === added[0].fn, removed[0].capture], ['keydown', true, true])
})

test('form: an unchanged photo is not dirty and shows the saved comment', () => {
  const f = commentForm({ comment: 'Great view', comment_trevor: 0, hidden: 0 }, null, null)
  assert.deepEqual([f.text, f.shared, f.dirty, f.canShare, f.trevorReads], ['Great view', false, false, true, false])
  assert.equal(f.shareNote, 'Only you can see this comment.')
  assert.equal(f.remaining, COMMENT_MAX - 'Great view'.length)
})

test('form: editing makes it dirty; the share switch needs a comment and a visible photo', () => {
  const photo = { comment: null, comment_trevor: 0, hidden: 0 }
  assert.equal(commentForm(photo, '   ', null).dirty, false)                      // whitespace only is still "no comment"
  assert.equal(commentForm(photo, '   ', true).shared, false)
  const typed = commentForm(photo, 'Nice', null)
  assert.deepEqual([typed.dirty, typed.canShare, typed.shared], [true, true, false])
  const shared = commentForm(photo, 'Nice', true)
  assert.deepEqual([shared.dirty, shared.shared, shared.trevorReads, shared.shareNote], [true, true, true, 'Trevor can read this comment.'])
})

test('form: toggling only the share flag on a saved comment is a change', () => {
  const photo = { comment: 'Nice', comment_trevor: 0, hidden: 0 }
  assert.equal(commentForm(photo, null, true).dirty, true)
  assert.equal(commentForm({ ...photo, comment_trevor: 1 }, null, null).dirty, false)
})

test('form: a hidden photo can keep a comment but Trevor can never read it', () => {
  const f = commentForm({ comment: 'Private', comment_trevor: 1, hidden: 1 }, null, null)
  assert.deepEqual([f.canShare, f.shared, f.trevorReads], [false, true, false])
  assert.match(f.shareNote, /hidden.*never/i)
})

test('form: clearing a saved comment is a change and clears the share flag', () => {
  const f = commentForm({ comment: 'Nice', comment_trevor: 1, hidden: 0 }, '', null)
  assert.deepEqual([f.dirty, f.shared, f.trevorReads], [true, false, false])
})

test('form: the length limit', () => {
  const f = commentForm({ comment: '' }, 'x'.repeat(COMMENT_MAX + 1), null)
  assert.equal(f.tooLong, true)
  assert.equal(f.remaining, -1)
  assert.equal(commentForm({ comment: '' }, 'x'.repeat(COMMENT_MAX), null).tooLong, false)
})
