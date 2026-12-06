// Run with:  node --test tests/js/        (no dependencies; a stand-in `document` is enough)
//
// The place popup must show a hostile label / address as TEXT. It is built from nodes, so nothing is ever parsed as
// HTML: this test fails if anyone writes innerHTML/outerHTML/insertAdjacentHTML or puts markup into a URL.
import test from 'node:test'
import assert from 'node:assert/strict'

import { buildPlacePopup } from '../../src/pages/placePopup.js'

const FORBIDDEN = new Set(['innerHTML', 'outerHTML'])

function makeDoc() {
  const created = []
  const doc = {
    created,
    createElement(tag) {
      const children = []
      const raw = { tag, children, style: { cssText: '' }, textContent: '', appendChild(c) { children.push(c); return c } }
      const node = new Proxy(raw, {
        set(target, prop, value) {
          if (FORBIDDEN.has(prop)) throw new Error(`${String(prop)} must not be used`)
          target[prop] = value
          return true
        },
        get(target, prop) {
          if (prop === 'insertAdjacentHTML') throw new Error('insertAdjacentHTML must not be used')
          return target[prop]
        },
      })
      created.push(node)
      return node
    },
  }
  return doc
}

function walk(node, out = []) {
  out.push(node)
  node.children.forEach(c => walk(c, out))
  return out
}

const EVIL = '<img src=x onerror=alert(1)>'
const place = {
  label: EVIL, display_name: `</div><script>alert(2)</script>${EVIL}`, visit_count: 3,
  latitude: 51.5074, longitude: -0.1278, last_visited: '2026-11-30T10:00:00Z', timezone: 'Europe/London',
}
const visits = [{ arrived_at: '2026-11-29T08:00:00Z', departed_at: '2026-11-29T09:30:00Z', duration_mins: 90 }]

test('hostile label and address appear only as text', () => {
  const doc = makeDoc()
  const root = buildPlacePopup(place, visits, doc)
  const nodes = walk(root)
  const texts = nodes.map(n => n.textContent)
  assert.ok(texts.includes(place.label), 'label is shown as text')
  assert.ok(texts.includes(place.display_name), 'display name is shown as text')
  assert.ok(nodes.every(n => n.tag === 'div' || n.tag === 'a'), 'only plain div/a elements are created')
})

test('the Apple Maps link is https, opens safely, and carries no raw markup', () => {
  const doc = makeDoc()
  const link = walk(buildPlacePopup(place, visits, doc)).find(n => n.tag === 'a')
  assert.match(link.href, /^https:\/\/maps\.apple\.com\/\?ll=51\.5074,-0\.1278&q=/)
  assert.ok(!/[<>"']/.test(link.href), `href has raw markup characters: ${link.href}`)
  assert.equal(link.target, '_blank')
  assert.equal(link.rel, 'noopener noreferrer')
  assert.equal(link.textContent, '51.5074, -0.1278')
})

test('non-numeric coordinates cannot smuggle markup into the link or text', () => {
  const doc = makeDoc()
  const bad = { ...place, latitude: '"><script>alert(3)</script>', longitude: 'x' }
  const link = walk(buildPlacePopup(bad, null, doc)).find(n => n.tag === 'a')
  assert.ok(!/[<>"']/.test(link.href))
  assert.equal(link.textContent, 'NaN, NaN')
})

test('an unlabelled place with no address or visits still renders', () => {
  const doc = makeDoc()
  const root = buildPlacePopup({ latitude: 1, longitude: 2, visit_count: 0 }, null, doc)
  const texts = walk(root).map(n => n.textContent)
  assert.ok(texts.includes('Unlabelled place'))
  assert.ok(texts.includes('Last: never'))
})

test('each visit is listed with its duration', () => {
  const doc = makeDoc()
  const texts = walk(buildPlacePopup(place, visits, doc)).map(n => n.textContent)
  assert.ok(texts.some(t => t.includes('(1h 30m)') && t.includes('→')))
})

test('the safety net itself works: writing innerHTML on a created node throws', () => {
  const node = makeDoc().createElement('div')
  assert.throws(() => { node.innerHTML = '<b>x</b>' }, /must not be used/)
})

test('visit times use the formatter the page passes (trip time), with the place zone', () => {
  const doc = makeDoc()
  const seen = []
  const fmt = (ts, opts) => { seen.push([ts, opts.tz]); return 'T' }
  const cafe = { label: 'Cafe', latitude: 1, longitude: 2, visit_count: 1, timezone: 'Pacific/Auckland' }
  const stay = [{ arrived_at: '2026-12-06T01:00:00Z', departed_at: '2026-12-06T02:00:00Z', duration_mins: 60 }]
  const texts = walk(buildPlacePopup(cafe, stay, doc, fmt)).map(n => n.textContent)
  assert.ok(texts.includes('T → T (1h)'))
  assert.deepEqual(seen, [['2026-12-06T01:00:00Z', 'Pacific/Auckland'], ['2026-12-06T02:00:00Z', 'Pacific/Auckland']])
})
