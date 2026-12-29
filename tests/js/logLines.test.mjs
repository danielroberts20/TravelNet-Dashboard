// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { LEVELS, levelForLine, visibleLines } from '../../src/logLines.js'

const line = (text) => ({ text, level: levelForLine(text) })

test('the level comes from the second column, or from a traceback', () => {
  assert.equal(levelForLine('t | CRITICAL | m | x'), 'err')
  assert.equal(levelForLine('t | \x1b[33mWARNING\x1b[0m | m | x'), 'warn')
  assert.equal(levelForLine('t | IMPORTANT | m | x'), 'important')
  assert.equal(levelForLine('Traceback (most recent call last):'), 'err')
  assert.equal(levelForLine('plain words'), 'info')
})

test('level filters, and TravelNet keeps its Prefect lines apart', () => {
  const lines = [line('t | DEBUG | m | a'), line('t | INFO | m | b'), line('t | ERROR | m | c'), line('t | INFO | m | [PREFECT] d')]
  const texts = (opts) => visibleLines(lines, opts).map((l) => l.text.split('| ').pop())
  assert.deepEqual(texts({ travelnet: true, prefectOnly: false, minRank: 20 }), ['b', 'c'])
  assert.deepEqual(texts({ travelnet: true, prefectOnly: false, minRank: 40 }), ['c'])
  assert.deepEqual(texts({ travelnet: true, prefectOnly: true, minRank: 40 }), ['[PREFECT] d'])
  assert.deepEqual(texts({ travelnet: false, prefectOnly: false, minRank: 0 }), ['a', 'b', 'c', '[PREFECT] d'])
  assert.deepEqual(LEVELS.map(([, rank]) => rank), [0, 20, 25, 30, 40])
})
