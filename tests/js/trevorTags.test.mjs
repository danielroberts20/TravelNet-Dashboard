// Run with:  node --test tests/js/
// Trevor's reply tags: <NEXT> questions become buttons, <CITE:id> numbered markers with the entry, <SPEC> an aside.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseReply, stripNext, historyForApi, citeNumbers, citeLabel, citePreview, NEXT_MAX } from '../../src/trevorChat.js'

const journal = [
  { kind: 'journal', id: 'aaa111', date: '2026-12-03', place: 'Melbourne', text: 'Run club, then a long walk.' },
  { kind: 'journal', id: 'bbb222', date: '2026-12-04', text: 'Meal prep day.' },
  { kind: 'photo', photo_id: 3 },
]

test('next-question tags become up to three buttons and leave the text', () => {
  const r = parseReply('You walked 8 km.\n\n<NEXT>How was my sleep?</NEXT>\n<NEXT> Spending   this week? </NEXT>' +
    '<NEXT>How was my sleep?</NEXT><NEXT>Four</NEXT><NEXT>Five</NEXT>')
  assert.deepEqual(r.next, ['How was my sleep?', 'Spending this week?', 'Four'])
  assert.equal(r.next.length, NEXT_MAX)
  assert.equal(r.markdown, 'You walked 8 km.')
  assert.equal(r.plain, 'You walked 8 km.')
})

test('citations are numbered in order of first use and linked to their journal source', () => {
  const r = parseReply('Social week.<CITE:aaa111> Meal prep too <CITE:bbb222>, and run club again <CITE: aaa111 >.', journal)
  assert.equal(r.markdown, 'Social week.[1](#cite-aaa111) Meal prep too [2](#cite-bbb222), and run club again [1](#cite-aaa111).')
  assert.equal(r.plain, 'Social week.[1] Meal prep too [2], and run club again [1].')
  assert.deepEqual(r.cites.map(c => [c.n, c.id, c.source?.date]), [[1, 'aaa111', '2026-12-03'], [2, 'bbb222', '2026-12-04']])
  assert.deepEqual([...citeNumbers(r.cites)], [['aaa111', 1], ['bbb222', 2]])
})

test('a citation of an entry that is not among the sources still gets a number, with no source', () => {
  const r = parseReply('Odd.<CITE:zzz999>', journal)
  assert.deepEqual(r.cites, [{ n: 1, id: 'zzz999', source: null }])
})

test('citations listed at the end (how Trevor writes them today) become a row of markers', () => {
  const r = parseReply('Themes: work and friends.\n\n<CITE:aaa111>\n<CITE:bbb222>\n\n<NEXT>Which theme is biggest?</NEXT>', journal)
  assert.equal(r.markdown, 'Themes: work and friends.\n\n[1](#cite-aaa111)\n[2](#cite-bbb222)')
  assert.deepEqual(r.next, ['Which theme is biggest?'])
})

test('speculation becomes a marked aside; several paragraphs become a quote', () => {
  assert.equal(parseReply('Mood dipped. <SPEC>Maybe the [rain] mattered.</SPEC>').markdown,
    'Mood dipped. [Maybe the \\[rain\\] mattered.](#spec)')
  assert.equal(parseReply('Mood dipped. <SPEC>Maybe the rain mattered.</SPEC>').plain, 'Mood dipped. Maybe the rain mattered.')
  assert.equal(parseReply('A.\n<SPEC>One.\n\nTwo.</SPEC>').markdown, 'A.\n\n> One.\n>\n> Two.')
})

test('stray, unclosed and malformed tags are removed, other text is kept', () => {
  const r = parseReply('Fine <b>day</b>.<NEXT>cut off\n</SPEC><CITE:bad id> <CITE:')
  assert.equal(r.markdown, 'Fine <b>day</b>.cut off')
  assert.deepEqual(r.next, [])
  assert.equal(parseReply('').markdown, '')
  assert.equal(parseReply(null).markdown, '')
})

test('history sent back to Trevor drops its suggestions but keeps citations', () => {
  const ms = [{ role: 'user', content: '<NEXT>mine</NEXT>' },
    { role: 'assistant', content: 'A.<CITE:aaa111>\n\n<NEXT>Q?</NEXT>', steps: [], sources: [], figures: [] }]
  assert.deepEqual(historyForApi(ms), [{ role: 'user', content: '<NEXT>mine</NEXT>' }, { role: 'assistant', content: 'A.<CITE:aaa111>' }])
  assert.equal(stripNext('x <NEXT>a</NEXT>\n\n\n\ny'), 'x\n\ny')
})

test('citation labels and previews', () => {
  assert.equal(citeLabel(journal[0]), 'Thu 3 Dec 2026 · Melbourne')
  assert.equal(citeLabel(journal[1]), 'Fri 4 Dec 2026')
  assert.equal(citeLabel(null), 'Journal entry')
  assert.equal(citePreview('short  text\nhere'), 'short text here')
  const p = citePreview('word '.repeat(100), 40)
  assert.ok(p.endsWith('…') && p.length <= 41 && !p.includes('  '))
})
