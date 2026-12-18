// Pure helpers for the ML coverage card (no React, so node:test can run them).

export const DOMAINS = ['health', 'location', 'pi', 'spend', 'weather']

/** Shade bucket: 0 none, 1 = 1-2 domains, 2 = 3-4 domains, 3 = all five. */
export function bucket(score) {
  if (!score) return 0
  if (score <= 2) return 1
  if (score <= 4) return 2
  return 3
}

/** Percent of days (0-100, 1 dp) where a domain is complete. */
export function domainPct(days, domain) {
  if (!days.length) return 0
  const n = days.filter(d => d[`${domain}_complete`]).length
  return Math.round((n / days.length) * 1000) / 10
}

/** Current and longest runs of fully complete (score 5) days. Input sorted ascending. */
export function streaks(days) {
  let longest = 0, run = 0
  for (const d of days) {
    run = d.score === 5 ? run + 1 : 0
    if (run > longest) longest = run
  }
  return { current: run, longest }
}

/** Domains missing on a day. */
export function missingDomains(day) {
  return DOMAINS.filter(k => !day[`${k}_complete`])
}

/** Most recent incomplete days that have at least some data, newest first. */
export function recentGaps(days, limit = 6) {
  return days.filter(d => d.score > 0 && d.score < 5).slice(-limit).reverse()
}

/** 0/1 series for the last n days, for a sparkline. */
export function trend(days, domain, n = 30) {
  return days.slice(-n).map(d => (d[`${domain}_complete`] ? 1 : 0))
}
