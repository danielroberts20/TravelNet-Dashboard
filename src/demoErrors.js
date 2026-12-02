// Pure helper (no Vite env, so Node tests can import it): turns a demo server refusal into an event type.
// The demo server answers with { error, demo: <code> } and a status code; anything else is not ours.
export function classifyDemoResponse(status, body) {
  const code = body && typeof body === 'object' ? body.demo : undefined
  if (!code) return null
  if (status === 401 && code === 'no_session') return { type: 'no_session' }
  if (status === 429 && code === 'limit_reached') return { type: 'limit_reached', reason: body.reason || 'unknown' }
  if (status === 429 && code === 'rate_limited') return { type: 'rate_limited', message: body.error }
  if (status === 403 && code === 'read_only') return { type: 'read_only', message: body.error }
  return null
}

export const REASON_TEXT = {
  time: 'The 20 minute time limit was reached.',
  requests: 'The request limit for one session was reached.',
  blocked_writes: 'Too many attempts to change data (this demo is read-only).',
}
