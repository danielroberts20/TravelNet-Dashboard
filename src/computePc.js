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
  const requestedAt = parse(lease.shutdown_requested_at)
  // A recent guard report means the PC is on, unless a shutdown was requested after it (the report then describes a
  // PC that has since been told to turn off; TravelNet's reachability check decides).
  // Also not if TravelNet is watching the PC and saw it become unreachable after the report (someone turned it off at
  // home: power button, Start > Shut down).
  const wentOffAt = state.ssh_polling === true && state.ssh_reachable === false ? parse(state.ssh_changed_at) : null
  const fresh = hbAt !== null && nowMs - hbAt <= FRESH_MINUTES * 60000 && !(requestedAt !== null && requestedAt > hbAt)
    && !(wentOffAt !== null && wentOffAt > hbAt)
  const on = state.ssh_reachable === true || fresh
  const status = on ? 'on' : (state.error && !hb ? 'unknown' : 'off')

  let deadline = null
  if (on && fresh && hb.situation === 'person_signed_in') {
    deadline = { text: 'No automatic shutdown while someone is signed in at the PC', tone: 'dim' }
  } else if (on && fresh && hb.deadline) {
    const left = parse(hb.deadline) - nowMs
    let why = REASON[hb.reason] || hb.reason || 'limit'
    if (hb.reason === 'lease' && lease.lease_reason) why = `lease: ${lease.lease_reason}`
    const shadow = hb.mode !== 'live'
    if (left > 0) {
      deadline = { text: `${shadow ? 'Would shut down (shadow mode)' : 'Shuts down'} in ${formatDuration(left)}, at ${formatUtc(parse(hb.deadline))} (${why})`, tone: left <= 3600000 && !shadow ? 'warn' : 'normal' }
    } else {
      deadline = { text: `${shadow ? 'Past the deadline; live mode would have shut it down' : 'Past its deadline'} (${why})`, tone: shadow ? 'dim' : 'warn' }
    }
  }

  const leaseUntil = parse(lease.lease_until)
  const hasLease = leaseUntil !== null && leaseUntil > nowMs
  // One shutdown line only: when the guard's deadline is known it already accounts for the lease (the later of the
  // 24 h limit or grace and the lease wins), so the separate lease line is shown only when there is no deadline.
  const leaseText = deadline ? null : hasLease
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

// A wake or shutdown in progress: how far along to draw the bar, and what to say.
// The bar fills to 80% over the usual time, then creeps towards 95% until the state changes or the limit passes.
export const TRANSITIONS = {
  wake: { target: 'on', expectedMs: 60000, limitMs: 300000, label: 'Waking the PC', usual: 'usually about a minute' },
  shutdown: { target: 'off', expectedMs: 20000, limitMs: 180000, label: 'Shutting down', usual: 'usually under 30 s' },
}

export function transitionProgress(kind, startedMs, nowMs, status) {
  const t = TRANSITIONS[kind]
  if (!t) return null
  const elapsed = Math.max(0, nowMs - startedMs)
  const clock = `${Math.floor(elapsed / 60000)}:${String(Math.floor(elapsed / 1000) % 60).padStart(2, '0')}`
  if (status === t.target) return { pct: 100, done: true, timedOut: false, text: `${t.label}: done (${clock})` }
  if (elapsed > t.limitMs) {
    return { pct: 100, done: false, timedOut: true,
      text: kind === 'wake' ? `The PC is still not reachable after ${clock}. It may be off at the wall, or WSL did not start.`
                            : `The PC still looks on after ${clock}. Check it, or try Shut down again.` }
  }
  const pct = elapsed <= t.expectedMs
    ? 80 * elapsed / t.expectedMs
    : 80 + 15 * (1 - Math.exp(-(elapsed - t.expectedMs) / t.expectedMs))
  return { pct: Math.round(pct), done: false, timedOut: false, text: `${t.label}… ${clock} (${t.usual})` }
}

export const POLL_MS = { idle: 30000, transition: 5000 }

// What "Keep on" does, said plainly: a lease only keeps the PC on for longer; it never turns it on.
export function leaseHint(status) {
  if (status === 'on') return 'Keep on sets a lease: the PC stays on until it ends (the power guard waits for it).'
  return 'Keep on only sets a lease. It does not turn the PC on: press Wake as well (in either order).'
}
