// Pure helpers for the hub pages (kept free of React so node:test can run them).

export const STATUS = { OK: 'ok', WARN: 'warn', BAD: 'bad', UNKNOWN: 'unknown' }

const HOUR = 3600 * 1000
const DAY = 24 * HOUR

/** Whole milliseconds since a timestamp, or null when it is missing or unreadable. */
export function ageMs(ts, now = Date.now()) {
  if (!ts) return null
  const t = typeof ts === 'number' ? ts * 1000 : Date.parse(ts)
  return Number.isNaN(t) ? null : Math.max(0, now - t)
}

/** "5m ago", "3h ago", "2d ago"; "never" when there is no timestamp. */
export function agoLabel(ts, now = Date.now()) {
  const age = ageMs(ts, now)
  if (age == null) return 'never'
  if (age < HOUR) return `${Math.floor(age / 60000)}m ago`
  if (age < DAY) return `${Math.floor(age / HOUR)}h ago`
  return `${Math.floor(age / DAY)}d ago`
}

/** Days until an ISO date-time (negative when past), or null. */
export function daysUntil(ts, now = Date.now()) {
  const t = ts ? Date.parse(ts) : NaN
  return Number.isNaN(t) ? null : Math.ceil((t - now) / DAY)
}

/** ok / warn / bad for how old something is: warn past `warnHours`, bad past `badHours`. */
export function freshness(ts, warnHours, badHours, now = Date.now()) {
  const age = ageMs(ts, now)
  if (age == null) return STATUS.UNKNOWN
  if (age > badHours * HOUR) return STATUS.BAD
  if (age > warnHours * HOUR) return STATUS.WARN
  return STATUS.OK
}

/** The worst of several statuses (bad over warn over ok; unknown only if nothing else is known). */
export function worst(statuses) {
  const rank = { [STATUS.BAD]: 3, [STATUS.WARN]: 2, [STATUS.OK]: 1, [STATUS.UNKNOWN]: 0 }
  return statuses.reduce((a, b) => (rank[b] > rank[a] ? b : a), STATUS.UNKNOWN)
}

/** Bank accounts the owner can actually use: the provider's own test accounts are left out. */
export function realAccounts(accounts) {
  return (accounts || []).filter((a) => !a.sandbox)
}

/** {live, shadow, off} counts over the real accounts. */
export function accountCounts(accounts) {
  const counts = { live: 0, shadow: 0, off: 0 }
  for (const a of realAccounts(accounts)) counts[a.mode] = (counts[a.mode] || 0) + 1
  return counts
}

/** The Endute / bank API card: any error is bad, a stale sync or a consent renewal inside two weeks is a warning. */
export function bankApiCard(accounts, now = Date.now()) {
  const real = realAccounts(accounts)
  const active = real.filter((a) => a.mode !== 'off')
  const counts = accountCounts(accounts)
  if (!active.length) {
    return { status: STATUS.UNKNOWN, value: 'Not syncing', sub: `${real.length} account${real.length === 1 ? '' : 's'} found, all off` }
  }
  const errored = active.filter((a) => a.last_error)
  const lastSync = active.map((a) => a.last_sync_at).filter(Boolean).sort().pop()
  const renewals = active.map((a) => daysUntil(a.consent_renewal_due, now)).filter((d) => d != null)
  const soonest = renewals.length ? Math.min(...renewals) : null
  let status = freshness(lastSync, 6, 24, now)         // the sync runs every 3 hours
  if (status === STATUS.UNKNOWN) status = STATUS.WARN
  if (soonest != null && soonest <= 14 && status === STATUS.OK) status = STATUS.WARN
  if (soonest != null && soonest <= 0) status = STATUS.BAD
  if (errored.length) status = STATUS.BAD
  const parts = [counts.live && `${counts.live} live`, counts.shadow && `${counts.shadow} shadow`, counts.off && `${counts.off} off`]
  const sub = errored.length
    ? `${errored.length} account${errored.length === 1 ? '' : 's'} failing`
    : `synced ${agoLabel(lastSync, now)}` + (soonest != null && soonest <= 30 ? ` · consent renews in ${soonest}d` : '')
  return { status, value: parts.filter(Boolean).join(' · '), sub }
}

/** The staleness flag the Backups API reports for a source ("revolut", "wise", "fx", ...), or undefined. */
function backupInfo(backups, key) {
  const local = backups && backups.local
  return local ? local[key] : undefined
}

/** Manual-upload card. TravelNet decides what "stale" means per source; this only reads its verdict. */
export function uploadsCard(sources, backups, now = Date.now()) {
  const manual = (sources || []).filter((s) => s.uploads || s.last_upload)
  if (!manual.length) return { status: STATUS.UNKNOWN, value: 'No uploads yet', sub: '' }
  const rows = manual.map((s) => {
    const key = s.source.startsWith('wise') ? 'wise' : s.source
    const info = backupInfo(backups, key)
    const stale = info ? Boolean(info.stale || info.error) : null
    return { source: s.source, stale, age: agoLabel(s.last_upload, now), covered_to: s.covered_to }
  })
  const staleOnes = rows.filter((r) => r.stale)
  const status = staleOnes.length ? STATUS.WARN : rows.every((r) => r.stale === null) ? STATUS.UNKNOWN : STATUS.OK
  const newest = manual.map((s) => s.last_upload).filter(Boolean).sort().pop()
  return {
    status,
    value: staleOnes.length ? `${staleOnes.length} stale` : 'Up to date',
    sub: staleOnes.length ? staleOnes.map((r) => r.source).join(', ') : `last upload ${agoLabel(newest, now)}`,
  }
}

/** Backup card from the Backups API: every database and upload backup it lists. */
export function backupsCard(backups) {
  if (!backups) return { status: STATUS.UNKNOWN, value: 'Loading', sub: '' }
  const local = backups.local || {}
  const infos = [local.db, backups.remote, local.revolut, local.wise, local.fx].filter(Boolean)
  if (!infos.length) return { status: STATUS.UNKNOWN, value: 'No backups listed', sub: '' }
  const bad = infos.filter((i) => i.error || i.stale)
  return {
    status: bad.length ? STATUS.BAD : STATUS.OK,
    value: bad.length ? `${bad.length} of ${infos.length} stale` : `${infos.length} fresh`,
    sub: local.db && local.db.modified ? `database: ${local.db.modified}` : '',
  }
}

/** Exchange-rate card: TravelNet's own staleness verdict, plus the newest rate date. */
export function fxCard(fxLatest, backups) {
  const info = backupInfo(backups, 'fx')
  const status = !fxLatest ? STATUS.UNKNOWN : info ? (info.stale || info.error ? STATUS.WARN : STATUS.OK) : STATUS.UNKNOWN
  return { status, value: fxLatest || 'No rates', sub: 'newest rate date' }
}

export function categoriserCard(c) {
  const open = (c?.uncategorised || 0)
  const low = (c?.low_confidence || 0)
  return {
    status: open > 0 ? STATUS.WARN : low > 0 ? STATUS.WARN : STATUS.OK,
    value: open > 0 ? `${open} uncategorised` : 'All categorised',
    sub: `${low} low confidence · ${c?.reviewed || 0} reviewed`,
  }
}

export function queueCard(queue) {
  const n = queue?.total || 0
  const kinds = Object.entries(queue?.kinds || {}).map(([k, v]) => `${v} ${k.replaceAll('_', ' ')}`).join(', ')
  return { status: n > 0 ? STATUS.WARN : STATUS.OK, value: n > 0 ? `${n} to review` : 'Nothing to review', sub: kinds }
}

/** "£1,234" style money for GBP figures; other currencies keep their code. */
export function money(n, currency = 'GBP') {
  const v = Number(n)
  if (Number.isNaN(v)) return '—'
  const abs = Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const sign = v < 0 ? '-' : ''
  return currency === 'GBP' ? `${sign}£${abs}` : `${sign}${abs} ${currency}`
}

/** SVG polyline points for a small line chart of `values` inside width x height. */
export function sparkPoints(values, width = 240, height = 48) {
  if (!values || values.length === 0) return ''
  const max = Math.max(...values, 1)
  const step = values.length > 1 ? width / (values.length - 1) : 0
  return values.map((v, i) => `${(i * step).toFixed(1)},${(height - (v / max) * (height - 4) - 2).toFixed(1)}`).join(' ')
}

/** One line for what a name rule would do: "14 rows match (1 flagged as an unusual amount, 2 already named)". */
export function previewLabel(p) {
  if (!p) return ''
  const bits = []
  if (p.unique) bits.push(`${p.unique} flagged as an unusual amount`)
  if (p.already_named) bits.push(`${p.already_named} already named`)
  return `${p.matches} row${p.matches === 1 ? '' : 's'} match` + (bits.length ? ` (${bits.join(', ')})` : '')
}

/** The category hint banner text, or null when there is nothing useful to say. */
export function hintText(item) {
  const h = item && item.hint
  if (!h) return null
  if (h.unique) return 'This merchant has been seen before, but never for an amount like this. It may be a different kind of purchase.'
  const s = h.suggestion
  if (!s) return null
  if (s.category === item.category && s.sub_category === item.sub_category) return null
  const where = s.example ? `${s.example.merchant} (${s.example.amount} ${s.example.currency})` : 'a similar transaction'
  const times = s.count === 1 ? `${where} was` : `${s.count} similar transactions (e.g. ${where}) were`
  return `${times} previously categorised as ${s.category} / ${s.sub_category}. Use the same?`
}

// ---------------------------------------------------------------- Location hub

/** Last GPS fix: how old it is. The phone reports every few minutes, so a few hours of silence is worth a look. */
export function lastFixCard(latest, now = Date.now()) {
  if (!latest) return { status: STATUS.UNKNOWN, value: 'No fixes yet', sub: '' }
  const battery = latest.battery != null ? ` · battery ${Math.round(latest.battery)}%` : ''
  return {
    status: freshness(latest.timestamp, 3, 12, now),
    value: agoLabel(latest.timestamp, now),
    sub: `${latest.source}${battery}`,
  }
}

/** Fixes received since midnight UTC. Zero is only worrying once the day is well under way. */
export function pointsCard(today, mix, now = Date.now()) {
  const total = today?.total || 0
  const hour = new Date(now).getUTCHours()
  const mixText = Object.entries(mix || {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(' · ')
  return {
    status: total > 0 ? STATUS.OK : hour >= 6 ? STATUS.WARN : STATUS.UNKNOWN,
    value: `${total.toLocaleString()} today`,
    sub: mixText ? `7 days: ${mixText}` : '',
  }
}

/** Places still waiting for a reverse-geocode lookup. A handful is normal between runs; a pile is not. */
export function geocodeCard(backlog) {
  const n = backlog || 0
  return {
    status: n === 0 ? STATUS.OK : n > 200 ? STATUS.BAD : STATUS.WARN,
    value: n === 0 ? 'None waiting' : `${n} waiting`,
    sub: 'places without an address lookup',
  }
}

/** Visited places with no name. */
export function unnamedPlacesCard(places) {
  const n = places?.unnamed || 0
  return {
    status: n === 0 ? STATUS.OK : STATUS.WARN,
    value: n === 0 ? 'All named' : `${n} unnamed`,
    sub: `${places?.known || 0} known places`,
  }
}

/** Where the trip is now: country and how long, with the current place if inside one. */
export function whereCard(country, tz, places) {
  if (!country) return { status: STATUS.UNKNOWN, value: 'Unknown', sub: '' }
  const bits = [`day ${country.days + 1}`]
  if (tz?.to_tz) bits.push(tz.to_tz)
  const here = places?.current?.label
  return {
    status: STATUS.OK,
    value: country.country,
    sub: (here ? `at ${here} · ` : '') + bits.join(' · '),
  }
}

/** The likely cause of a silence in the data, as a badge colour. */
export function gapVariant(reason) {
  if (reason === 'In flight') return 'blue'
  if (reason === 'Unknown') return 'yellow'
  return 'dim'
}

/** "3h 20m" for a duration in minutes; "—" when missing. */
export function minutesLabel(mins) {
  const n = Number(mins)
  if (!mins && mins !== 0) return '—'
  if (Number.isNaN(n)) return '—'
  if (n < 60) return `${Math.round(n)}m`
  const h = Math.floor(n / 60)
  const m = Math.round(n % 60)
  return m ? `${h}h ${m}m` : `${h}h`
}

// ---------------------------------------------------------------- Health hub

/** "6h 10m" for a number of hours; "—" when missing. */
export function hoursLabel(h) {
  const n = Number(h)
  if (h == null || Number.isNaN(n)) return '—'
  const total = Math.round(n * 60)
  const hh = Math.floor(total / 60)
  const mm = total % 60
  return hh ? (mm ? `${hh}h ${mm}m` : `${hh}h`) : `${mm}m`
}

/** "slightly_pleasant" becomes "Slightly pleasant". */
export function humanize(s) {
  if (!s) return ''
  const t = String(s).replaceAll('_', ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Newest health data from any stream. The watch syncs through the day, so hours of silence are worth a look. */
export function healthSyncCard(latest, now = Date.now()) {
  const stamps = Object.entries(latest || {}).filter(([k, v]) => v && (k === 'heart_rate' || k === 'quantity'))
  if (!stamps.length) return { status: STATUS.UNKNOWN, value: 'No data yet', sub: '' }
  const [key, ts] = stamps.sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]))[0]
  return { status: freshness(ts, 6, 24, now), value: agoLabel(ts, now), sub: key === 'heart_rate' ? 'heart rate' : 'measurements' }
}

export const SLEEP_ISSUES = { watch_died: 'Watch died mid-sleep', watch_off: 'Watch was taken off' }
const SLEEP_ISSUE_SHORT = { watch_died: 'Watch died', watch_off: 'Watch taken off' }

/** Last night's sleep: under six hours is worth a note, under four is poor. A partly recorded night is neither. */
export function sleepCard(sleep) {
  if (!sleep) return { status: STATUS.UNKNOWN, value: 'No sleep recorded', sub: '' }
  if (sleep.issue) return { status: STATUS.UNKNOWN, value: SLEEP_ISSUE_SHORT[sleep.issue] || 'Partly recorded', sub: 'night partly recorded' }
  const st = sleep.stages || {}
  const bits = ['Deep', 'REM', 'Core'].filter((k) => st[k]).map((k) => `${k.toLowerCase()} ${hoursLabel(st[k])}`)
  return {
    status: sleep.hours < 4 ? STATUS.BAD : sleep.hours < 6 ? STATUS.WARN : STATUS.OK,
    value: hoursLabel(sleep.hours),
    sub: bits.join(' · '),
  }
}

/** Data gaps: a critical open one is bad, any open one is a warning. */
export function gapsCard(gaps) {
  const open = (gaps?.open || 0) + (gaps?.confirmed || 0)
  const crit = gaps?.critical_open || 0
  return {
    status: crit > 0 ? STATUS.BAD : open > 0 ? STATUS.WARN : STATUS.OK,
    value: open > 0 ? `${open} open` : 'No open gaps',
    sub: crit > 0 ? `${crit} critical`
      : gaps?.explained ? `${gaps.explained} from a watch night you flagged`
        : `${gaps?.resolved || 0} resolved · ${gaps?.unrecoverable || 0} lost`,
  }
}

export function workoutsCard(w, now = Date.now()) {
  if (!w || !w.week_count) return { status: STATUS.UNKNOWN, value: 'None this week', sub: w?.last ? `last ${agoLabel(w.last.start_ts, now)}` : '' }
  return {
    status: STATUS.OK,
    value: `${w.week_count} this week`,
    sub: `${w.week_minutes} min${w.last ? ` · last ${agoLabel(w.last.start_ts, now)}` : ''}`,
  }
}

/** Mood: how long since the last entry (a prompt to log one), with the 14-day average. */
export function moodCard(mood, now = Date.now()) {
  const last = mood?.last
  if (!last) return { status: STATUS.UNKNOWN, value: 'No entries', sub: '' }
  const avg = mood.avg_14d != null ? ` · 14-day average ${mood.avg_14d > 0 ? '+' : ''}${mood.avg_14d}` : ''
  return { status: freshness(last.start_ts, 48, 96, now), value: humanize(last.classification), sub: `${agoLabel(last.start_ts, now)}${avg}` }
}

/** Points for a line through values that can be negative (mood, from -1 to 1), scaled to fill the box. */
export function signedLinePoints(values, width = 240, height = 48) {
  if (!values || !values.length) return ''
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = hi - lo || 1
  const step = values.length > 1 ? width / (values.length - 1) : 0
  return values.map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - ((v - lo) / span) * (height - 4)).toFixed(1)}`).join(' ')
}

// ---------------------------------------------------------------- Overview

export const UPLOAD_LABELS = {
  location_shortcuts: 'Location (Shortcuts)',
  location_overland: 'Location (Overland)',
  health: 'Health',
  transactions: 'Transactions',
  fx_rates: 'FX Rates',
  workouts: 'Workouts',
}

/** Per-source stale limit in days, or undefined for the default 48 h. Transactions come from manual monthly exports (Revolut, Wise, CommBank), so they use the longest of those limits. Revisit once bank feeds are API-driven. */
function uploadLimitDays(key, backups) {
  const by = backups?.stale_days_by_source || {}
  if (key === 'fx_rates') return by.fx
  if (key === 'transactions') return Math.max(by.revolut || 0, by.wise || 0, by.commbank || 0) || 35
  return undefined
}

/** Colour word for how old an upload is: red past 48 h, yellow past 25 h. A source with its own limit (days) turns red past it. */
export function staleVariant(ts, limitDays, now = Date.now()) {
  const t = ts == null ? NaN : typeof ts === 'number' ? ts * 1000 : Date.parse(ts)
  if (limitDays && !Number.isNaN(t)) {
    const h = (now - t) / 3600000
    return h > limitDays * 24 ? 'red' : h > (limitDays - 1) * 24 ? 'yellow' : 'green'
  }
  if (Number.isNaN(t)) return 'red'
  const hrs = (now - t) / 3600000
  if (hrs > 48) return 'red'
  if (hrs > 25) return 'yellow'
  return 'green'
}

const LABEL_OF = { finance: 'Finance', location: 'Location', health: 'Health' }

/**
 * Everything that needs a look, worst first: failing Watchdog checks, stale backups and uploads, error log lines in the
 * last day, undigested warnings and open review items. Each is { key, severity ('bad' | 'warn'), text, to } where `to` is
 * a route, or an in-page anchor starting with '#'. Empty means all clear. Inputs that have not loaded yet are skipped,
 * so a slow route never reads as a problem.
 */
export function attentionItems({ counts, watchdog, status, backups, logs, now = Date.now() } = {}) {
  const items = []

  const checks = watchdog?.checks || {}
  const failing = Object.keys(checks).filter((k) => checks[k].ok === false)
  if (failing.length) {
    items.push({ key: 'watchdog', severity: 'bad', to: '#watchdog',
      text: `Watchdog: ${failing.length} check${failing.length === 1 ? '' : 's'} failing (${failing.join(', ')})` })
  }

  if (backups) {
    const local = backups.local || {}
    const rows = [['database', local.db], ['remote database', backups.remote], ['health', local.health], ['workouts', local.workouts],
      ['Shortcuts location', local.location?.shortcut], ['Overland location', local.location?.overland],
      ['Revolut', local.revolut], ['Wise', local.wise], ['FX', local.fx]]
    const stale = rows.filter(([, info]) => info && (info.stale || info.error)).map(([name]) => name)
    if (stale.length) items.push({ key: 'backups', severity: 'bad', to: '/backups', text: `Stale backups: ${stale.join(', ')}` })
  }

  if (status?.last_upload) {
    const stale = Object.entries(UPLOAD_LABELS)
      .filter(([key]) => status.last_upload[key] !== undefined)
      .filter(([key]) => staleVariant(status.last_upload[key], uploadLimitDays(key, backups), now) === 'red')
      .map(([, label]) => label)
    if (stale.length) items.push({ key: 'uploads', severity: 'warn', to: '/backups', text: `No recent upload: ${stale.join(', ')}` })
  }

  if (Array.isArray(logs)) {
    const errors = logs.filter((r) => {
      const lvl = r.levelname || r.level || ''
      if (lvl !== 'ERROR' && lvl !== 'CRITICAL') return false
      const t = Date.parse(r.ts || r.created || r.timestamp || '')
      return Number.isNaN(t) || now - t <= 24 * 3600 * 1000
    })
    if (errors.length) items.push({ key: 'errors', severity: 'warn', to: '/logs', text: `${errors.length} error${errors.length === 1 ? '' : 's'} in the logs in the last day` })
  }

  const digest = status?.pending_digest_records || 0
  if (digest > 0) items.push({ key: 'digest', severity: 'warn', to: '/logs', text: `${digest} undigested warning${digest === 1 ? '' : 's'}` })

  for (const domain of ['finance', 'location', 'health']) {
    const n = counts?.[domain]?.total || 0
    if (n > 0) items.push({ key: `review-${domain}`, severity: 'warn', to: `/${domain}/review`, text: `${LABEL_OF[domain]}: ${n} item${n === 1 ? '' : 's'} to review` })
  }

  return items.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'bad' ? -1 : 1))
}

/**
 * The three domain cards on the Overview: { key, title, to, status, lines: [{ label, status, value }] } from each hub's
 * summary, reusing the hubs' own card builders so the two pages never disagree. A summary that has not loaded gives
 * an unknown card.
 */
export function domainCards({ finance, location, health, backups, now = Date.now() } = {}) {
  const line = (label, card) => ({ label, status: card.status, value: card.value })
  const make = (key, title, to, s, build) => {
    if (!s) return { key, title, to, status: STATUS.UNKNOWN, lines: [] }
    const lines = build(s)
    return { key, title, to, status: worst(lines.map((l) => l.status)), lines }
  }
  return [
    make('finance', 'Finance', '/finance', finance, (s) => [
      line('Bank API', bankApiCard(s.accounts, now)),
      line('Manual uploads', uploadsCard(s.sources, backups, now)),
      line('Categoriser', categoriserCard(s.categoriser)),
      line('Review', queueCard(s.queue)),
    ]),
    make('location', 'Location', '/location', location, (s) => [
      line('Last fix', lastFixCard(s.latest, now)),
      line('Where', whereCard(s.country, s.timezone, s.places)),
      line('Address lookups', geocodeCard(s.geocode_backlog)),
      line('Review', queueCard(s.queue)),
    ]),
    make('health', 'Health', '/health', health, (s) => [
      line('Last data', healthSyncCard(s.latest, now)),
      line('Sleep last night', sleepCard(s.today?.sleep)),
      line('Data gaps', gapsCard(s.gaps)),
      line('Review', queueCard(s.queue)),
    ]),
  ]
}
