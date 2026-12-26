import test from 'node:test'
import assert from 'node:assert/strict'
import { barHeight, basisText, hourTitle, surpriseTitle } from '../../src/routineCard.js'

test('hourTitle', () => {
  assert.equal(hourTitle({ hour: 7, chance: 0.1, simple: 0.2, away: null }), '07:00: 10% away, simple rule 20%')
  assert.equal(hourTitle({ hour: 12, chance: 0.7, simple: 0.5, away: 1 }), '12:00: 70% away, simple rule 50%, you were away')
  assert.equal(hourTitle({ hour: 12, chance: 0.7, simple: 0.5, away: 0 }), '12:00: 70% away, simple rule 50%, you were at base')
})
test('basisText', () => {
  assert.equal(basisText('model'), 'From the model.')
  assert.match(basisText('simple'), /^From the simple rule/)
})
test('surprise days', () => {
  assert.equal(surpriseTitle({ surprise: null }, 'Mon 1'), 'Mon 1: not scored yet')
  assert.equal(surpriseTitle({ surprise: 0.4, rank: null }, 'Mon 1'), 'Mon 1: too few days to rank it')
  assert.equal(surpriseTitle({ surprise: 0.9, rank: 0.97, answer: 'ill' }, 'Mon 1'),
    'Mon 1: more surprising than 97% of days like it (you said: ill)')
  assert.deepEqual([null, 0, 0.5].map((rank) => barHeight({ rank })), [0, 0.02, 0.5])
})
