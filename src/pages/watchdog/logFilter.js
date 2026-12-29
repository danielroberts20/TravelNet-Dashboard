// Pure functions, so node:test covers them (tests/js/watchdogLog.test.mjs).
const RANK = { info: 0, warning: 1, error: 2 }

// Lines at `level` or worse that contain `text`, whatever the case.
export function filterLog(lines, level, text) {
  const find = text.trim().toLowerCase()
  return lines.filter((l) => (RANK[l.level] ?? 0) >= (RANK[level] ?? 0) && (!find || l.text.toLowerCase().includes(find)))
}

// The same lines as a text file, with times in UTC.
export const logText = (lines) => lines.map((l) => [l.at, l.level.toUpperCase(), l.text].filter(Boolean).join(' | ')).join('\n') + '\n'
