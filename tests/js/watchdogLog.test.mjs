import test from 'node:test'
import assert from 'node:assert/strict'
import { filterLog, logText } from '../../src/pages/watchdog/logFilter.js'

const LINES = [
  { at: '2026-01-15T12:00:00Z', level: 'info', text: 'internet=True' },
  { at: '2026-01-15T12:01:00Z', level: 'warning', text: 'Internet is slow' },
  { at: null, level: 'error', text: 'Traceback' },
]

test('the log filter keeps a level and worse, and finds text in any case', () => {
  assert.equal(filterLog(LINES, 'info', '').length, 3)
  assert.deepEqual(filterLog(LINES, 'warning', '').map((l) => l.level), ['warning', 'error'])
  assert.deepEqual(filterLog(LINES, 'info', ' INTERNET ').map((l) => l.level), ['info', 'warning'])
})

test('the downloaded log keeps UTC times and leaves out a missing one', () => {
  assert.equal(logText(LINES.slice(1)), '2026-01-15T12:01:00Z | WARNING | Internet is slow\nERROR | Traceback\n')
})
