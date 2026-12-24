import test from 'node:test'
import assert from 'node:assert/strict'
import { dismissReasons, doneLabel, itemPlan, mapView } from '../../src/reviewCard.js'

const circle = (style, label) => ({ latitude: 0, longitude: 0, radius_m: 30, label, style })

test('the proposed circle is the preview and the points frame the view', () => {
  const v = mapView({ circles: [circle('current', 'Cafe'), circle('proposed', 'New spot')], points: [[0.001, 0.002]] })
  assert.equal(v.preview.label, 'New spot')
  assert.deepEqual(v.subPlaces.map((s) => s.name), ['Cafe'])
  assert.equal(v.fitTo.length, 5)
  assert.deepEqual(v.fitTo[4], [0.002, 0.001])
})

test('with nothing proposed every circle is framed', () => {
  const v = mapView({ circles: [circle('current', 'A'), circle('current', 'B')], points: [] })
  assert.equal(v.preview, null)
  assert.equal(v.fitTo.length, 8)
})

test('naming a spot opens its form and the new dismiss reasons read plainly', () => {
  const ex = { actions: [{ id: 'name_spot', needs: ['name'] }, { id: 'dismiss', reasons: ['circle_is_right'] }],
    suggestion: { action: 'name_spot', params: {} } }
  assert.deepEqual(itemPlan({ explanation: ex }, 'apply'), { kind: 'panel', panel: 'name_spot' })
  assert.deepEqual(dismissReasons(ex), [['circle_is_right', 'The circle is right']])
  assert.equal(doneLabel('widen'), 'Widened the circle')
  assert.equal(doneLabel('mark_main'), 'Saved as the place itself')
  assert.equal(doneLabel('move_pin'), 'Moved the pin')
  assert.deepEqual(dismissReasons({ actions: [{ id: 'dismiss', reasons: ['pin_is_right'] }] }), [['pin_is_right', 'The pin is right']])
})

test('a circle marked to be framed stays in view beside a smaller proposal', () => {
  const v = mapView({ circles: [{ ...circle('current', 'Old'), frame: true }, circle('current', 'Other'), circle('proposed', 'New')], points: [] })
  assert.equal(v.fitTo.length, 8)
  assert.equal(doneLabel('shrink'), 'Shrank the place')
})
