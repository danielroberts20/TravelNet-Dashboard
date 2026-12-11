// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAT_MAX_HEIGHT, fitHeight, isSendKey } from '../../src/chatInput.js'

const key = (k, extra = {}) => ({ key: k, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false, keyCode: 13, ...extra })

test('Enter sends, Shift+Enter makes a new line', () => {
  assert.equal(isSendKey(key('Enter')), true)
  assert.equal(isSendKey(key('Enter', { shiftKey: true })), false)
  assert.equal(isSendKey(key('Enter', { altKey: true })), false)
  assert.equal(isSendKey(key('a')), false)
})

test('Enter while an input method is composing does not send', () => {
  assert.equal(isSendKey(key('Enter', { isComposing: true })), false)
  assert.equal(isSendKey(key('Enter', { keyCode: 229 })), false)
})

test('the box grows with its text, up to a limit, then scrolls', () => {
  assert.equal(fitHeight(20), 38)
  assert.equal(fitHeight(90), 90)
  assert.equal(fitHeight(5000), CHAT_MAX_HEIGHT)
  assert.equal(fitHeight(undefined), 38)
})
