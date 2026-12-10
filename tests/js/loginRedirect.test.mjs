// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { onLoginPage, shouldRedirectToLogin } from '../../src/loginRedirect.js'

test('the login page never redirects to itself', () => {
  assert.equal(shouldRedirectToLogin('/login'), false)
  assert.equal(shouldRedirectToLogin('/login/'), false)
  assert.equal(onLoginPage('/login'), true)
})

test('other pages still redirect to login on a 401', () => {
  for (const p of ['/', '/db', '/logs', '/loginx']) assert.equal(shouldRedirectToLogin(p), true)
})
