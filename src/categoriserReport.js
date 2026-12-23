// Pure helpers for the categoriser accuracy report (kept free of React so node:test can run them).

/** "88.7%" for a share between 0 and 1, or "n/a". */
export function pct(share) {
  if (share == null || Number.isNaN(Number(share))) return 'n/a'
  return `${(share * 100).toFixed(1).replace(/\.0$/, '')}%`
}

/** "84–92%" for a [low, high] pair of shares, or "" when there is none. */
export function range(interval) {
  if (!interval) return ''
  return `${Math.round(interval[0] * 100)}–${Math.round(interval[1] * 100)}%`
}

/**
 * The few figures shown before anything is unfolded: how the live categoriser does, how the new design does, and how
 * many rows the new design still sends to OpenAI. Without OpenAI answers, the local model stands in.
 */
export function headline(report) {
  const find = (key) => (report?.methods || []).find((m) => m.key === key)
  const rows = `${report?.holdout?.n ?? 0} reviewed rows`
  const live = find('live')
  const planned = find('layered')
  const tile = (label, m, sub) => ({ label, value: pct(m.accuracy_sub), sub })
  if (live && planned) {
    return [
      tile('Right today', live, rows),
      tile('New design', planned, 'memory, local model, then OpenAI'),
      { label: 'Still sent to OpenAI', value: pct(planned.openai_share), sub: 'by the new design' },
    ]
  }
  const local = find('memory_model') || find('model')
  return local ? [tile('Local model', local, rows)] : []
}

/**
 * How the local steps have done while running in shadow (recorded, not used), in a sentence or two. "" before the
 * first shadow run.
 */
export function shadowLine(shadow) {
  if (!shadow || !shadow.rows) return ''
  let line = `Shadow run: ${shadow.rows} new transactions, of which memory and the local model answered ` +
    `${shadow.local_answered} and matched what was written on ${shadow.agreed}.`
  if (shadow.reviewed) {
    line += ` On the ${shadow.reviewed} you have reviewed, they were right ${shadow.local_right} times and ` +
      `the written category ${shadow.written_right} times.`
  }
  return line
}

/** The method shown in detail first: the live one if the report has it, else the first. */
export function defaultMethod(report) {
  const methods = report?.methods || []
  return (methods.find((m) => m.key === 'live') || methods[0])?.key || ''
}

/** Per-category rows, the categories with the most test transactions first. */
export function categoryRows(method) {
  return Object.entries(method?.per_category || {})
    .map(([category, s]) => ({ category, ...s }))
    .sort((a, b) => b.support - a.support || a.category.localeCompare(b.category))
}

/**
 * The confusion matrix as a square grid: the same categories, in the same order, down the side and across the top.
 * Rows are what the owner chose, columns what the method said.
 */
export function confusionGrid(method) {
  const names = categoryRows(method).map((r) => r.category)
  return {
    names,
    rows: names.map((actual) => names.map((said) => method.confusion?.[actual]?.[said] || 0)),
  }
}

/** Calibration points placed in a size-by-size square: stated confidence across, share right up. */
export function calibrationPoints(method, size) {
  return (method?.calibration?.bins || []).map((b) => ({
    ...b,
    x: b.confidence * size,
    y: size - b.accuracy * size,
  }))
}
