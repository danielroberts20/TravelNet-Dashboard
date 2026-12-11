// Run with:  node --test tests/js/
import test from 'node:test'
import assert from 'node:assert/strict'
import { describePhoto } from '../../src/photoDescription.js'

test('a described photo shows its text and keywords', () => {
  const d = describePhoto({ id: 1, has_file: 1, hidden: 0, description: 'A pier at dusk.', description_keywords: ['pier', 'dusk'],
    description_version: 'v8c', redescribe_queued: false })
  assert.equal(d.text, 'A pier at dusk.')
  assert.deepEqual(d.keywords, ['pier', 'dusk'])
  assert.equal(d.note, null)
  assert.equal(d.buttonLabel, 'Describe again at the next PC run')
  assert.equal(d.canQueue, true)
})

test('a photo with no description says why, by status', () => {
  assert.equal(describePhoto({ has_file: 1 }).note, 'Not described yet.')
  assert.match(describePhoto({ has_file: 1, description_status: 'flagged' }).note, /held back/)
  assert.match(describePhoto({ has_file: 1, description_status: 'skipped_burst' }).note, /nearby photo/)
  assert.match(describePhoto({ has_file: 1, description_status: 'error' }).note, /failed/)
  assert.equal(describePhoto({ has_file: 1 }).buttonLabel, 'Describe at the next PC run')
})

test('a queued photo says so and offers to cancel', () => {
  const d = describePhoto({ has_file: 1, description: 'Old text.', redescribe_queued: true })
  assert.equal(d.queued, true)
  assert.equal(d.buttonLabel, 'Cancel re-describe')
  assert.match(d.queuedNote, /next time the PC describes photos/)
})

test('hidden photos and photos without a stored image cannot be queued; the interview strip photo has no flags', () => {
  assert.equal(describePhoto({ has_file: 1, hidden: 1 }).canQueue, false)
  assert.equal(describePhoto({ has_file: 0 }).canQueue, false)
  assert.equal(describePhoto({ id: 4, description: 'Text.' }).canQueue, true)
  assert.equal(describePhoto(null), null)
})
