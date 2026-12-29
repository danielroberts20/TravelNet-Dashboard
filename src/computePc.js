// The browser's part of the Compute PC card: the bar and clock while a wake or shutdown is in progress. What the card
// says is written by the server (GET /api/v1/system/compute), which also sends the `transitions` table used here.

export function validLeaseHours(value, maxHours = 168) {
  const h = Number(value)
  return Number.isFinite(h) && h > 0 && h <= maxHours
}

// Which transition a Shut down answer starts: TravelNet says "sent" when an SSH route took the command and
// "requested" when none did (the guard will act). Older TravelNet answers count as sent.
export function shutdownKind(body) {
  return body && body.status === 'requested' ? 'shutdown_requested' : 'shutdown'
}

// The status the progress bar watches. For a requested shutdown the card's own status is "off" as soon as the request
// is recorded, so that would finish the bar at once; wait for the guard's report instead.
export function progressStatus(kind, state) {
  if (kind === 'shutdown_requested') return state.guard_off ? 'off' : 'on'
  return state.status
}

// How far along to draw the bar, and what to say. The bar fills to 80% over the usual time, then creeps towards 95%
// until the state changes or the limit passes. `t` is one entry of the server's transitions.
export function transitionProgress(t, startedMs, nowMs, status) {
  if (!t) return null
  const expected = t.expected_s * 1000
  const elapsed = Math.max(0, nowMs - startedMs)
  const clock = `${Math.floor(elapsed / 60000)}:${String(Math.floor(elapsed / 1000) % 60).padStart(2, '0')}`
  if (status === t.target) return { pct: 100, done: true, timedOut: false, text: `${t.label}: done (${clock})` }
  if (elapsed > t.limit_s * 1000) return { pct: 100, done: false, timedOut: true, text: t.late.replace('{clock}', clock) }
  const pct = elapsed <= expected ? 80 * elapsed / expected : 80 + 15 * (1 - Math.exp(-(elapsed - expected) / expected))
  return { pct: Math.round(pct), done: false, timedOut: false, text: `${t.label}… ${clock} (${t.usual})` }
}

// The card refreshes every 2 s while the tab is visible (1.5 s during a wake or shutdown); a hidden tab does not poll.
export const POLL_MS = { idle: 2000, transition: 1500 }
