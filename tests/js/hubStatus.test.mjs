import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ageMs, agoLabel, daysUntil, freshness, worst, accountCounts, bankApiCard, uploadsCard, backupsCard, fxCard,
  categoriserCard, queueCard, money, sparkPoints, previewLabel, hintText, STATUS,
  lastFixCard, pointsCard, geocodeCard, unnamedPlacesCard, whereCard, gapVariant, minutesLabel,
  hoursLabel, humanize, healthSyncCard, sleepCard, gapsCard, workoutsCard, moodCard, signedLinePoints,
  staleVariant, attentionItems, domainCards,
} from '../../src/hubStatus.js'

const NOW = Date.parse('2026-12-18T12:00:00Z')
const iso = (hoursAgo) => new Date(NOW - hoursAgo * 3600 * 1000).toISOString()

test('ago and freshness', () => {
  assert.equal(agoLabel(iso(0.5), NOW), '30m ago')
  assert.equal(agoLabel(iso(5), NOW), '5h ago')
  assert.equal(agoLabel(iso(60), NOW), '2d ago')
  assert.equal(agoLabel(null, NOW), 'never')
  assert.equal(ageMs('not a date', NOW), null)
  assert.equal(freshness(iso(1), 6, 24, NOW), STATUS.OK)
  assert.equal(freshness(iso(7), 6, 24, NOW), STATUS.WARN)
  assert.equal(freshness(iso(30), 6, 24, NOW), STATUS.BAD)
  assert.equal(freshness(undefined, 6, 24, NOW), STATUS.UNKNOWN)
  assert.equal(worst([STATUS.OK, STATUS.BAD, STATUS.WARN]), STATUS.BAD)
  assert.equal(worst([STATUS.UNKNOWN]), STATUS.UNKNOWN)
  assert.equal(daysUntil('2026-12-28T12:00:00Z', NOW), 10)
  assert.equal(daysUntil(null, NOW), null)
})

const acct = (over) => ({ id: 1, mode: 'shadow', sandbox: 0, last_sync_at: iso(1), last_error: null, consent_renewal_due: null, ...over })

test('bank API card: sandbox accounts do not count, errors are bad, stale syncs and near renewals warn', () => {
  assert.deepEqual(accountCounts([acct({ mode: 'live' }), acct({ mode: 'off' }), acct({ sandbox: 1, mode: 'shadow' })]),
    { live: 1, shadow: 0, off: 1 })
  assert.equal(bankApiCard([acct({ mode: 'off' })], NOW).status, STATUS.UNKNOWN)
  assert.equal(bankApiCard([acct()], NOW).status, STATUS.OK)
  assert.equal(bankApiCard([acct({ last_sync_at: iso(8) })], NOW).status, STATUS.WARN)
  assert.equal(bankApiCard([acct({ last_sync_at: iso(30) })], NOW).status, STATUS.BAD)
  assert.equal(bankApiCard([acct({ last_error: 'boom' })], NOW).status, STATUS.BAD)
  const soon = bankApiCard([acct({ consent_renewal_due: '2026-12-25T00:00:00Z' })], NOW)
  assert.equal(soon.status, STATUS.WARN)
  assert.match(soon.sub, /consent renews in/)
  assert.equal(bankApiCard([acct({ consent_renewal_due: '2026-12-01T00:00:00Z' })], NOW).status, STATUS.BAD)
  assert.equal(bankApiCard([acct({ last_sync_at: null })], NOW).status, STATUS.WARN)
})

test('uploads, backups and fx cards read the Backups API verdict', () => {
  const sources = [{ source: 'revolut', uploads: 2, last_upload: iso(10) }, { source: 'wise_usd', uploads: 1, last_upload: iso(900) }]
  const fresh = { local: { revolut: { stale: false }, wise: { stale: false }, fx: { stale: false }, db: { modified: 'today' } }, remote: {} }
  assert.equal(uploadsCard(sources, fresh, NOW).status, STATUS.OK)
  const stale = { local: { revolut: { stale: false }, wise: { stale: true } } }
  const u = uploadsCard(sources, stale, NOW)
  assert.equal(u.status, STATUS.WARN)
  assert.equal(u.sub, 'wise_usd')
  assert.equal(uploadsCard([], fresh, NOW).status, STATUS.UNKNOWN)
  assert.equal(uploadsCard(sources, null, NOW).status, STATUS.UNKNOWN)
  assert.equal(backupsCard(null).status, STATUS.UNKNOWN)
  assert.equal(backupsCard(fresh).status, STATUS.OK)
  assert.equal(backupsCard(stale).status, STATUS.BAD)          // a stale upload backup counts too
  assert.equal(backupsCard({ local: { db: { stale: true } } }).status, STATUS.BAD)
  assert.equal(fxCard('2026-12-15', fresh).status, STATUS.OK)
  assert.equal(fxCard('2026-12-01', { local: { fx: { stale: true } } }).status, STATUS.WARN)
  assert.equal(fxCard(null, fresh).status, STATUS.UNKNOWN)
})

test('categoriser and queue cards', () => {
  assert.equal(categoriserCard({ uncategorised: 0, low_confidence: 0, reviewed: 5 }).status, STATUS.OK)
  assert.equal(categoriserCard({ uncategorised: 3, low_confidence: 0 }).value, '3 uncategorised')
  assert.equal(categoriserCard({ uncategorised: 0, low_confidence: 2 }).status, STATUS.WARN)
  assert.equal(queueCard({ total: 0, kinds: {} }).status, STATUS.OK)
  const q = queueCard({ total: 3, kinds: { unique_amount: 3 } })
  assert.equal(q.status, STATUS.WARN)
  assert.equal(q.sub, '3 unique amount')
})

test('money, sparkline and labels', () => {
  assert.equal(money(1234.5), '£1,234.50')
  assert.equal(money(-3), '-£3.00')
  assert.equal(money(-3.4, 'AUD'), '-3.40 AUD')
  assert.equal(money('x'), '—')
  assert.equal(sparkPoints([]), '')
  assert.equal(sparkPoints([5]).split(' ').length, 1)
  assert.equal(sparkPoints([1, 2, 3]).split(' ').length, 3)
  assert.equal(previewLabel({ matches: 1, unique: 0, already_named: 0 }), '1 row match')
  assert.equal(previewLabel({ matches: 14, unique: 1, already_named: 2 }), '14 rows match (1 flagged as an unusual amount, 2 already named)')
  assert.equal(previewLabel(null), '')
})

test('category hint text', () => {
  const base = { category: 'Shopping', sub_category: 'General' }
  assert.equal(hintText(base), null)
  assert.equal(hintText({ ...base, hint: { suggestion: null, unique: false } }), null)
  assert.match(hintText({ ...base, hint: { unique: true } }), /never for an amount like this/)
  const s = { category: 'Food & Dining', sub_category: 'Bar', count: 3, of: 3, example: { merchant: 'VELUDO', amount: -24, currency: 'AUD' } }
  assert.equal(hintText({ ...base, hint: { suggestion: s, unique: false } }),
    '3 similar transactions (e.g. VELUDO (-24 AUD)) were previously categorised as Food & Dining / Bar. Use the same?')
  assert.match(hintText({ ...base, hint: { suggestion: { ...s, count: 1 }, unique: false } }), /^VELUDO \(-24 AUD\) was previously/)
  assert.equal(hintText({ ...base, hint: { suggestion: { ...s, category: 'Shopping', sub_category: 'General' }, unique: false } }), null)
})

test('location cards: last fix age, points today, geocode backlog, unnamed places, where', () => {
  assert.equal(lastFixCard(null, NOW).status, STATUS.UNKNOWN)
  const fresh = lastFixCard({ timestamp: iso(0.2), source: 'overland', battery: 81.4 }, NOW)
  assert.equal(fresh.status, STATUS.OK)
  assert.match(fresh.sub, /overland · battery 81%/)
  assert.equal(lastFixCard({ timestamp: iso(5), source: 'overland' }, NOW).status, STATUS.WARN)
  assert.equal(lastFixCard({ timestamp: iso(20), source: 'overland' }, NOW).status, STATUS.BAD)

  assert.equal(pointsCard({ total: 3083 }, { overland: 20000, shortcuts: 0 }, NOW).status, STATUS.OK)
  assert.match(pointsCard({ total: 3083 }, { overland: 20000, shortcuts: 12 }, NOW).sub, /20000 overland · 12 shortcuts/)
  assert.equal(pointsCard({ total: 0 }, {}, NOW).status, STATUS.WARN)                          // noon UTC, nothing yet
  assert.equal(pointsCard({ total: 0 }, {}, Date.parse('2026-12-18T02:00:00Z')).status, STATUS.UNKNOWN)

  assert.equal(geocodeCard(0).status, STATUS.OK)
  assert.equal(geocodeCard(12).status, STATUS.WARN)
  assert.equal(geocodeCard(500).status, STATUS.BAD)
  assert.equal(unnamedPlacesCard({ unnamed: 0, known: 148 }).value, 'All named')
  assert.equal(unnamedPlacesCard({ unnamed: 2, known: 148 }).status, STATUS.WARN)

  assert.equal(whereCard(null).status, STATUS.UNKNOWN)
  const w = whereCard({ country: 'Australia', days: 96 }, { to_tz: 'Australia/Melbourne' }, { current: { label: 'Nomads' } })
  assert.equal(w.value, 'Australia')
  assert.equal(w.sub, 'at Nomads · day 97 · Australia/Melbourne')
})

test('gap badge colours and duration labels', () => {
  assert.equal(gapVariant('In flight'), 'blue')
  assert.equal(gapVariant('Unknown'), 'yellow')
  assert.equal(gapVariant('Phone off'), 'dim')
  assert.equal(minutesLabel(45), '45m')
  assert.equal(minutesLabel(200), '3h 20m')
  assert.equal(minutesLabel(120), '2h')
  assert.equal(minutesLabel(null), '—')
})

test('health cards: sync age, sleep, gaps, workouts, mood', () => {
  assert.equal(hoursLabel(6.17), '6h 10m')
  assert.equal(hoursLabel(8), '8h')
  assert.equal(hoursLabel(0.5), '30m')
  assert.equal(hoursLabel(null), '—')
  assert.equal(humanize('slightly_pleasant'), 'Slightly pleasant')

  assert.equal(healthSyncCard(null, NOW).status, STATUS.UNKNOWN)
  const fresh = healthSyncCard({ heart_rate: iso(0.5), quantity: iso(3), sleep: iso(1) }, NOW)
  assert.equal(fresh.status, STATUS.OK)
  assert.equal(fresh.sub, 'heart rate')
  assert.equal(healthSyncCard({ heart_rate: iso(10), quantity: iso(8) }, NOW).status, STATUS.WARN)
  assert.equal(healthSyncCard({ heart_rate: iso(40), quantity: iso(30) }, NOW).status, STATUS.BAD)

  assert.equal(sleepCard(null).status, STATUS.UNKNOWN)
  const slept = sleepCard({ hours: 7.5, stages: { Core: 4, Deep: 1.5, REM: 2 } })
  assert.equal(slept.status, STATUS.OK)
  assert.equal(slept.sub, 'deep 1h 30m · rem 2h · core 4h')
  assert.equal(sleepCard({ hours: 5, stages: {} }).status, STATUS.WARN)
  assert.equal(sleepCard({ hours: 3, stages: {} }).status, STATUS.BAD)

  assert.equal(gapsCard({ open: 0, confirmed: 0, resolved: 4, unrecoverable: 2 }).status, STATUS.OK)
  assert.equal(gapsCard({ open: 1, confirmed: 1, critical_open: 0 }).value, '2 open')
  assert.equal(gapsCard({ open: 1, critical_open: 1 }).status, STATUS.BAD)

  assert.equal(workoutsCard({ week_count: 0, last: null }, NOW).status, STATUS.UNKNOWN)
  assert.match(workoutsCard({ week_count: 3, week_minutes: 95, last: { start_ts: iso(5) } }, NOW).sub, /95 min · last 5h ago/)

  assert.equal(moodCard({ last: null }, NOW).status, STATUS.UNKNOWN)
  const m = moodCard({ last: { start_ts: iso(5), classification: 'slightly_pleasant' }, avg_14d: 0.2 }, NOW)
  assert.equal(m.value, 'Slightly pleasant')
  assert.match(m.sub, /14-day average \+0.2/)
  assert.equal(moodCard({ last: { start_ts: iso(60), classification: 'neutral' } }, NOW).status, STATUS.WARN)
  assert.equal(moodCard({ last: { start_ts: iso(120), classification: 'neutral' } }, NOW).status, STATUS.BAD)
})

test('signed line points fill the box for negative values', () => {
  assert.equal(signedLinePoints([], 100, 20), '')
  const pts = signedLinePoints([-1, 0, 1], 100, 20).split(' ')
  assert.equal(pts[0], '0.0,18.0')
  assert.equal(pts[2], '100.0,2.0')
  assert.equal(signedLinePoints([0.3], 100, 20), '0.0,18.0')
})

test('staleVariant: thresholds and per-source limit', () => {
  const at = (h) => new Date(NOW - h * 3600000).toISOString()
  assert.equal(staleVariant(at(2), undefined, NOW), 'green')
  assert.equal(staleVariant(at(30), undefined, NOW), 'yellow')
  assert.equal(staleVariant(at(60), undefined, NOW), 'red')
  assert.equal(staleVariant(null, undefined, NOW), 'red')
  assert.equal(staleVariant(at(30), 2, NOW), 'yellow')
  assert.equal(staleVariant(at(60), 2, NOW), 'red')
  assert.equal(staleVariant(at(10), 2, NOW), 'green')
  assert.equal(staleVariant(NOW / 1000 - 3600, undefined, NOW), 'green')
})

test('attentionItems: empty when all is well, worst first when not', () => {
  const at = (h) => new Date(NOW - h * 3600000).toISOString()
  const fine = {
    counts: { finance: { total: 0 }, location: { total: 0 }, health: { total: 0 } },
    watchdog: { checks: { api: { ok: true }, internet: { ok: true } } },
    status: { pending_digest_records: 0, last_upload: { health: at(3), fx_rates: at(5) } },
    backups: { local: { db: { stale: false } }, remote: { stale: false } },
    logs: [{ level: 'INFO', ts: at(1) }],
    now: NOW,
  }
  assert.deepEqual(attentionItems(fine), [])
  assert.deepEqual(attentionItems({}), [])

  const bad = attentionItems({
    ...fine,
    counts: { finance: { total: 2 }, location: { total: 1 }, health: { total: 0 } },
    watchdog: { checks: { api: { ok: false }, shelly: { ok: false }, internet: { ok: true } } },
    status: { pending_digest_records: 1, last_upload: { health: at(3), location_overland: at(100) } },
    backups: { local: { db: { stale: true }, wise: { error: 'x' } }, remote: { stale: false } },
    logs: [{ level: 'ERROR', ts: at(2) }, { levelname: 'CRITICAL', ts: at(30) }, { level: 'ERROR', ts: at(5) }, { level: 'WARNING', ts: at(1) }],
  })
  assert.deepEqual(bad.map((i) => i.key), ['watchdog', 'backups', 'uploads', 'errors', 'digest', 'review-finance', 'review-location'])
  assert.equal(bad[0].severity, 'bad')
  assert.equal(bad[0].to, '#watchdog')
  assert.match(bad[0].text, /2 checks failing \(api, shelly\)/)
  assert.match(bad[1].text, /database, Wise/)
  assert.match(bad[2].text, /Location \(Overland\)/)
  assert.match(bad[3].text, /2 errors/)
  assert.match(bad[4].text, /1 undigested warning$/)
  assert.equal(bad[5].to, '/finance/review')
  assert.equal(bad.filter((i) => i.severity === 'warn').length, 5)
})

test('attentionItems: unloaded inputs are not problems', () => {
  assert.deepEqual(attentionItems({ watchdog: null, status: null, backups: null, logs: undefined, counts: null }), [])
  assert.deepEqual(attentionItems({ watchdog: { checks: {} } }), [])
})

test('domainCards: unknown until loaded, worst line decides', () => {
  const none = domainCards({})
  assert.deepEqual(none.map((c) => [c.key, c.status, c.lines.length]), [['finance', STATUS.UNKNOWN, 0], ['location', STATUS.UNKNOWN, 0], ['health', STATUS.UNKNOWN, 0]])
  const health = {
    latest: { heart_rate: iso(1), quantity: iso(2) },
    today: { sleep: { hours: 7, stages: {} } },
    gaps: { open: 1, confirmed: 0, critical_open: 1, resolved: 0, unrecoverable: 0 },
    queue: { total: 0, kinds: {} },
  }
  const cards = domainCards({ health, now: NOW })
  const h = cards.find((c) => c.key === 'health')
  assert.equal(h.status, STATUS.BAD)
  assert.deepEqual(h.lines.map((l) => l.label), ['Last data', 'Sleep last night', 'Data gaps', 'Review'])
  assert.equal(h.to, '/health')
  assert.equal(cards.find((c) => c.key === 'finance').lines.length, 0)
})

test('attentionItems: transactions use the monthly-export limit, not 48 h', () => {
  const at = (d) => new Date(NOW - d * 86400000).toISOString()
  const mk = (d) => attentionItems({
    status: { last_upload: { transactions: at(d) } },
    backups: { stale_days_by_source: { revolut: 35, wise: 35, commbank: 35 } },
    now: NOW,
  })
  assert.deepEqual(mk(10), [])
  assert.deepEqual(mk(40).map((i) => i.key), ['uploads'])
})

test("a partly recorded night is neither poor nor short", () => {
  const card = sleepCard({ hours: 1.5, stages: { Core: 1.5 }, issue: "watch_died" })
  assert.equal(card.status, STATUS.UNKNOWN)
  assert.equal(card.sub, "Watch died mid-sleep")
})
