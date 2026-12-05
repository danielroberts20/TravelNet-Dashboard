// Pure helpers for the Overview page's Compute PC card (tested in tests/js/computePc.test.mjs).
// Input: GET /api/compute/state → { lease, ssh_reachable, heartbeat, error }.

export const FRESH_MINUTES = 20   // a guard report newer than this describes the PC now (it reports every 10 min)

const REASON = {
  hard_limit: '24 h limit after a TravelNet wake',
  grace: 'grace period: the boot was not a TravelNet wake',
  lease: 'lease',
  shutdown_requested: 'shutdown requested',
}

export function formatDuration(ms) {
  const mins = Math.max(0, Math.round(ms / 60000))
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60), m = mins % 60
  if (h < 48) return m ? `${h} h ${m} min` : `${h} h`
  return `${Math.floor(h / 24)} d ${h % 24} h`
}

export function formatUtc(ms) {
  if (ms === null || Number.isNaN(ms)) return '—'
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
}

const parse = s => (s ? Date.parse(s) : null)

export function describeComputePc(state, nowMs = Date.now()) {
  if (!state) return { status: 'loading' }
  const hb = state.heartbeat || null
  const lease = state.lease || {}
  const hbAt = parse(hb?.at)
  const fresh = hbAt !== null && nowMs - hbAt <= FRESH_MINUTES * 60000
  const on = state.ssh_reachable === true || fresh
  const status = on ? 'on' : (state.error && !hb ? 'unknown' : 'off')

  let deadline = null
  if (on && fresh && hb.situation === 'person_signed_in') {
    deadline = { text: 'No automatic shutdown while someone is signed in at the PC', tone: 'dim' }
  } else if (on && fresh && hb.deadline) {
    const left = parse(hb.deadline) - nowMs
    const why = REASON[hb.reason] || hb.reason || 'limit'
    const shadow = hb.mode !== 'live'
    if (left > 0) {
      deadline = { text: `${shadow ? 'Would shut down (shadow mode)' : 'Shuts down'} in ${formatDuration(left)}, at ${formatUtc(parse(hb.deadline))} (${why})`, tone: left <= 3600000 && !shadow ? 'warn' : 'normal' }
    } else {
      deadline = { text: `${shadow ? 'Past the deadline; live mode would have shut it down' : 'Past its deadline'} (${why})`, tone: shadow ? 'dim' : 'warn' }
    }
  }

  const leaseUntil = parse(lease.lease_until)
  const hasLease = leaseUntil !== null && leaseUntil > nowMs
  const leaseText = hasLease
    ? `Kept on until ${formatUtc(leaseUntil)} (${formatDuration(leaseUntil - nowMs)} left)${lease.lease_reason ? `: ${lease.lease_reason}` : ''}`
    : 'No lease'

  let guard = 'Not reporting yet'
  if (hb) {
    guard = `${hb.mode === 'live' ? 'Live' : 'Shadow'}${hb.guard_version ? ` · v${hb.guard_version}` : ''}`
    if (!fresh && hbAt !== null) guard += ` · last report ${formatDuration(nowMs - hbAt)} ago`
  }

  return {
    status,
    statusText: { on: 'On', off: 'Off', unknown: 'Unknown' }[status],
    woken: lease.woken_at ? formatUtc(parse(lease.woken_at)) : '—',
    guard,
    deadline,
    hasLease,
    leaseText,
    maxLeaseHours: lease.lease_max_hours || 168,
    canWake: status !== 'on',
    canShutdown: status === 'on',
    error: state.error || null,
  }
}

export function validLeaseHours(value, maxHours = 168) {
  const h = Number(value)
  return Number.isFinite(h) && h > 0 && h <= maxHours
}
