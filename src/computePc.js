import { dayLabel } from './time.js'
// Pure helpers for the Compute PC card on the Status page (tested in tests/js/computePc.test.mjs).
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
  const at = new Date(ms).toISOString()
  return `${dayLabel(at)} ${at.slice(11, 16)} UTC`
}

const parse = s => (s ? Date.parse(s) : null)

// fmt formats an instant (ms) for display; the card passes the Dashboard's trip-time formatter, tests use UTC.
export function describeComputePc(state, nowMs = Date.now(), fmt = formatUtc) {
  if (!state) return { status: 'loading' }
  const hb = state.heartbeat || null
  const lease = state.lease || {}
  const hbAt = parse(hb?.at)
  const requestedAt = parse(lease.shutdown_requested_at)
  // A recent guard report means the PC is on, unless a shutdown was requested after it (the report then describes a
  // PC that has since been told to turn off; TravelNet's reachability check decides).
  // Also not if TravelNet is watching the PC and saw it become unreachable after the report (someone turned it off at
  // home: power button, Start > Shut down).
  const pollWentOffAt = state.ssh_polling === true && state.ssh_reachable === false ? parse(state.ssh_changed_at) : null
  // TravelNet's live look at the PC's SSH ports (a plain connect, so it works with no recent wake). `stable` means the
  // last two readings agree, so a single dropped packet never flips the card; `changed_at` is when it last flipped.
  const probe = state.probe && state.probe.stable === true ? state.probe : null
  const probeWentOffAt = probe && probe.open === false ? parse(probe.changed_at) : null
  const probeOn = probe !== null && probe.wsl === true
  const offTimes = [pollWentOffAt, probeWentOffAt].filter(t => t !== null)
  const wentOffAt = offTimes.length ? Math.max(...offTimes) : null
  const recent = hbAt !== null && nowMs - hbAt <= FRESH_MINUTES * 60000
  // The guard's own report that it is turning the PC off (live mode, or a shutdown the owner asked for, which it carries
  // out even in shadow mode). It shuts down a minute after reporting, so the report no longer means "on".
  const guardOff = recent && hb.action === 'shutdown' && (hb.mode === 'live' || hb.reason === 'shutdown_requested')
  const fresh = recent && !guardOff && !(requestedAt !== null && requestedAt > hbAt)
    && !(wentOffAt !== null && wentOffAt > hbAt)
  const on = state.ssh_reachable === true || probeOn || fresh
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
      deadline = { text: `${shadow ? 'Would shut down (shadow mode)' : 'Shuts down'} in ${formatDuration(left)}, at ${fmt(parse(hb.deadline))} (${why})`, tone: left <= 3600000 && !shadow ? 'warn' : 'normal' }
    } else {
      deadline = { text: `${shadow ? 'Past the deadline; live mode would have shut it down' : 'Past its deadline'} (${why})`, tone: shadow ? 'dim' : 'warn' }
    }
  }

  const leaseUntil = parse(lease.lease_until)
  const hasLease = leaseUntil !== null && leaseUntil > nowMs
  // One shutdown line only: when the guard's deadline is known it already accounts for the lease (the later of the
  // 24 h limit or grace and the lease wins), so the separate lease line is shown only when there is no deadline.
  const leaseText = deadline ? null : hasLease
    ? `Kept on until ${fmt(leaseUntil)} (${formatDuration(leaseUntil - nowMs)} left)${lease.lease_reason ? `: ${lease.lease_reason}` : ''}`
    : 'No lease'

  let guard = 'Not reporting yet'
  if (hb) {
    guard = `${hb.mode === 'live' ? 'Live' : 'Shadow'}${hb.guard_version ? ` · v${hb.guard_version}` : ''}`
    if (!fresh && hbAt !== null) guard += ` · last report ${formatDuration(nowMs - hbAt)} ago`
  }

  return {
    status,
    statusText: { on: 'On', off: 'Off', unknown: 'Unknown' }[status],
    woken: lease.woken_at ? fmt(parse(lease.woken_at)) : '—',
    guard,
    deadline,
    hasLease,
    leaseText,
    maxLeaseHours: lease.lease_max_hours || 168,
    canWake: status !== 'on',
    canShutdown: status === 'on',
    guardOff,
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
  // No SSH route reached the PC (WSL down and no Windows route): TravelNet recorded the request and the PC's power guard
  // carries it out at its next check. Done when the guard reports it is turning the PC off (progressStatus below).
  shutdown_requested: { target: 'off', expectedMs: 300000, limitMs: 900000, label: 'Shutdown requested',
    usual: 'no SSH route reached the PC; its power guard turns it off at its next check, within 10 min' },
}

// Which transition a Shut down answer starts: TravelNet says "sent" when an SSH route took the command and
// "requested" when none did (the guard will act). Older TravelNet answers count as sent.
export function shutdownKind(body) {
  return body && body.status === 'requested' ? 'shutdown_requested' : 'shutdown'
}

// The status the progress bar watches. For a requested shutdown the card's own status is "off" as soon as the request
// is recorded, so that would finish the bar at once; wait for the guard's report instead.
export function progressStatus(kind, d) {
  if (kind === 'shutdown_requested') return d.guardOff ? 'off' : 'on'
  return d.status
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
        : kind === 'shutdown_requested' ? `The power guard has not reported turning the PC off after ${clock}. Someone may be signed in at the PC, or the guard is not running.`
        : `The PC still looks on after ${clock}. Check it, or try Shut down again.` }
  }
  const pct = elapsed <= t.expectedMs
    ? 80 * elapsed / t.expectedMs
    : 80 + 15 * (1 - Math.exp(-(elapsed - t.expectedMs) / t.expectedMs))
  return { pct: Math.round(pct), done: false, timedOut: false, text: `${t.label}… ${clock} (${t.usual})` }
}

// The card refreshes every 2 s while the tab is visible (1.5 s during a wake or shutdown); a hidden tab does not poll.
export const POLL_MS = { idle: 2000, transition: 1500 }

// What "Keep on" does, said plainly: a lease only keeps the PC on for longer; it never turns it on.
export function leaseHint(status) {
  if (status === 'on') return 'Keep on sets a lease: the PC stays on until it ends (the power guard waits for it).'
  return 'Keep on only sets a lease. It does not turn the PC on: press Wake as well (in either order).'
}
