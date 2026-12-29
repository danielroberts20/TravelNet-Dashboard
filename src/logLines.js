// Reading the TravelNet, Trevor and Watchdog log lines ("time | LEVEL | module | message"). Tested by
// tests/js/logLines.test.mjs.
export const LEVEL_RANK = { debug: 10, info: 20, important: 25, warn: 30, err: 40 }
export const LEVELS = [['All', 0], ['INFO+', 20], ['IMPORTANT+', 25], ['WARNING+', 30], ['ERROR+', 40]]
export const LEVEL_TONE = { important: 'blue', err: 'red', warn: 'orange', debug: 'teal', info: 'green' }

export function levelForLine(line) {
  const clean = line.replace(/\x1b\[[0-9;]*m/g, '')
  const parts = clean.split('|').map((s) => s.trim())
  if (parts.length >= 2) {
    const level = parts[1].toUpperCase()
    if (level === 'ERROR' || level === 'CRITICAL') return 'err'
    if (level === 'WARNING') return 'warn'
    if (level === 'IMPORTANT') return 'important'
    if (level === 'DEBUG') return 'debug'
    if (level === 'INFO') return 'info'
  }
  const l = clean.toLowerCase()
  return l.includes('traceback') || l.includes('exception') ? 'err' : 'info'
}

// Which lines are shown. TravelNet keeps its Prefect lines apart: `prefectOnly` shows only them, else they are left out.
export function visibleLines(lines, { travelnet, prefectOnly, minRank }) {
  return lines.filter((l) => {
    const prefect = l.text.includes('[PREFECT]')
    if (travelnet && prefectOnly) return prefect
    return (LEVEL_RANK[l.level] ?? 20) >= minRank && !(travelnet && prefect)
  })
}
