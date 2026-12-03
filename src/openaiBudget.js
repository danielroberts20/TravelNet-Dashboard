// Pure helpers for the OpenAI credit card on the Overview page (kept free of React so node:test can run them).

const usd = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toFixed(2)

/**
 * What the card shows for a /api/openai/budget answer.
 *   tone: 'off' (not configured: show nothing), 'error' (no figures at all), 'low', or 'ok'
 *   fill: percent of the starting credit that is left, clamped to 0..100, for the bar
 */
export function describeBudget(b) {
  if (!b || b.configured === false) return { tone: 'off' }
  if (b.remaining == null) return { tone: 'error', message: `OpenAI usage unavailable (${b.error || 'no data'})` }
  const fill = b.starting > 0 ? Math.max(0, Math.min(100, (b.remaining / b.starting) * 100)) : 0
  return {
    tone: b.low ? 'low' : 'ok',
    remaining: usd(b.remaining), starting: usd(b.starting), spent: usd(b.spent), since: b.since,
    fill: Math.round(fill * 10) / 10,
    note: b.stale ? `Last update failed (${b.error || 'error'}); showing figures from ${b.as_of || 'earlier'}.` : null,
    asOf: b.as_of || null,
  }
}
