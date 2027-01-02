import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHOICES, MIXABLE, answerProblem, confirmed, keepable, duration, fitPoints, keyOf, km, mapLines, modeText, sourceText, timeText,
         totals } from '../../src/travelLog.js'

const journey = (over = {}) => ({ start_ts: 'a', end_ts: 'b', mode: 'car', source: 'rule', modes: null, start: '09:00',
  end: '09:20', days_later: 0, distance_m: 5000, duration_mins: 20, correctable: true, track: [[1, 1], [2, 2]], ...over })

test('names a journey by its mode, and a mixed one by its parts', () => {
  assert.equal(modeText(journey()), 'Car or taxi')
  assert.equal(modeText(journey({ mode: 'mixed', modes: ['walk', 'train'] })), 'Walk + Train, tram or tube')
  assert.equal(modeText(journey({ mode: 'mixed' })), 'More than one')
  assert.equal(modeText(journey({ mode: 'something new' })), 'Not sure')
})

test('says where the mode came from', () => {
  assert.equal(sourceText(journey()), 'guessed from speed')
  assert.equal(sourceText(journey({ source: 'label' })), 'your answer')
  assert.equal(sourceText(journey({ correctable: false })), 'from your flight records')
})

test('formats distance, time and a journey past midnight', () => {
  assert.equal(km(450), '0.5 km')
  assert.equal(km(1234000), '1,234 km')
  assert.equal(km(null), '—')
  assert.equal(duration(45), '45 min')
  assert.equal(duration(125), '2 h 5 min')
  assert.equal(timeText(journey({ days_later: 1 })), '09:00 to 09:20 (+1 day)')
})

test('totals distance by mode and leaves out what was not a journey', () => {
  const out = totals([journey(), journey({ mode: 'walk', distance_m: 900 }), journey(),
    journey({ mode: 'not_a_journey', distance_m: 99999 })])
  assert.deepEqual(out.map((t) => [t.mode, t.distance_m, t.count]), [['car', 10000, 2], ['walk', 900, 1]])
})

test('draws the day faint, then the journeys, the picked one last', () => {
  const one = journey()
  const two = journey({ start_ts: 'c', mode: 'walk' })
  const day = { track: [[0, 0], [3, 3]], journeys: [one, two, journey({ start_ts: 'd', mode: 'not_a_journey' })] }
  const all = mapLines(day)
  assert.deepEqual(all.map((l) => l.id), [null, keyOf(one), keyOf(two)])
  const picked = mapLines(day, keyOf(one))
  assert.deepEqual(picked.map((l) => l.id), [null, keyOf(two), keyOf(one)])
  assert.equal(picked[1].opacity, 0.35)
  assert.deepEqual(fitPoints(day, keyOf(one)), one.track)
  assert.equal(fitPoints(day).length, 8)
})

test('offers every answer and asks for two parts of a mixed one', () => {
  assert.equal(CHOICES.length, 10)
  assert.equal(MIXABLE.includes('mixed'), false)
  assert.equal(answerProblem(null, []), 'Choose how you travelled.')
  assert.equal(answerProblem('mixed', ['walk']), 'Tick at least two.')
  assert.equal(answerProblem('mixed', ['walk', 'bus']), null)
  assert.equal(answerProblem('bus', []), null)
})

test("only an unanswered guess that is one of the choices can be kept", () => {
  const j = { correctable: true, source: "rule", mode: "cycle" }
  assert.ok(keepable(j))
  assert.ok(keepable({ ...j, source: "model" }))
  for (const no of [{ source: "label" }, { mode: "road" }, { mode: "unknown" }, { mode: "mixed" }, { correctable: false }])
    assert.ok(!keepable({ ...j, ...no }))
})

test('counts a journey as confirmed once answered, or when it is a recorded flight', () => {
  assert.ok(confirmed(journey({ source: 'label' })))
  assert.ok(confirmed(journey({ correctable: false })))
  assert.ok(!confirmed(journey()))
  assert.ok(!confirmed(journey({ source: 'model' })))
})
