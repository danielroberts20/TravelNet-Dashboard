// The words and widths behind the trip phase card.
export const PHASES = {
  settled: { label: 'Settled', colour: 'var(--tn-green)' },
  moving: { label: 'Moving', colour: 'var(--tn-orange)' },
  transit: { label: 'Transit', colour: 'var(--tn-blue)' },
}

export const SHOWN = 12

export const where = (run) => run.country || run.country_code || 'Unknown country'

/** A run's heading: the owner's name for it, else the phase and the country. */
export function runTitle(run) {
  return run.name || `${PHASES[run.phase]?.label || run.phase} in ${where(run)}`
}

/** "working", or "looks like working" until the owner has answered. */
export const purposeWords = (run) => (run.purpose_confirmed ? run.purpose : `looks like ${run.purpose}`)

/** "17 Jun to now · 8 days", from already formatted dates. */
export function runDates(run, first, last) {
  const days = `${run.days} day${run.days === 1 ? '' : 's'}`
  if (run.open) return `${first} to now · ${days}`
  return run.days === 1 ? `${first} · ${days}` : `${first} to ${last} · ${days}`
}

/** The bar, oldest first: each run's share of all the days. Runs arrive newest first. */
export function bar(runs) {
  const total = runs.reduce((n, r) => n + (r.days || 0), 0)
  return total ? [...runs].reverse().map((r) => ({ key: r.first, phase: r.phase, share: (r.days || 0) / total, run: r })) : []
}
