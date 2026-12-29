import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripCards } from '../../src/v1Cards.js'

// The same saved answer the server's test compares its route to.
const finance = JSON.parse(readFileSync(new URL('../contract/v1/finance_cards.json', import.meta.url)))

test('server cards become strip cards', () => {
  const [bank] = stripCards(finance)
  const sent = finance.cards[0]
  assert.deepEqual(bank, { key: sent.key, label: sent.label, status: sent.status, value: sent.headline, sub: sent.detail, to: sent.link })
  assert.equal(stripCards(finance).find((c) => c.key === 'fx').to, undefined)
  assert.deepEqual(stripCards(null), [])
})
