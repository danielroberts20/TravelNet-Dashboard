// Shared helpers for the Journal page.

export const MAX_ENTRY_DAYS = 14   // mirrors TravelNet's MAX_COVERS_DAYS

export const inputStyle = {
  background: 'var(--bg)', border: '1px solid var(--border2)', color: 'var(--text-hi)',
  borderRadius: '5px', padding: '7px 10px', fontFamily: 'var(--mono)', fontSize: '13px',
  width: '100%', outline: 'none', colorScheme: 'dark', boxSizing: 'border-box',
}

export function fmtDay(iso, withYear = true) {
  if (!iso) return '—'
  const d = new Date(iso + 'T12:00:00Z')
  return d.toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC',
  })
}

export function fmtSpan(start, end) {
  return !end || start === end ? fmtDay(start) : `${fmtDay(start, false)} → ${fmtDay(end)}`
}

export function dayCount(start, end) {
  return Math.round((new Date(end + 'T00:00:00Z') - new Date(start + 'T00:00:00Z')) / 86400000) + 1
}

// WMO weather codes (Open-Meteo) → short text
const WMO = {
  0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 80: 'showers', 81: 'showers', 82: 'heavy showers',
  95: 'thunderstorm', 96: 'thunderstorm', 99: 'thunderstorm',
}
export const weatherText = (code) => (code == null ? null : (WMO[code] ?? `code ${code}`))

// Amounts are shown in the currency they were spent in, with the GBP equivalent in brackets.
export function money(amount, currency) {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency || 'GBP' }).format(amount)
  } catch {
    return `${currency || ''} ${Number(amount).toFixed(2)}`.trim()
  }
}

export function moneyBoth(amount, currency, gbp) {
  const local = money(amount, currency)
  return currency === 'GBP' || gbp == null ? local : `${local} (${money(gbp, 'GBP')})`
}

/** "A$273.09 (£144.56)", "A$120.00 + US$12.00 (£75.30)", or "£77.00"; null when nothing was spent. */
export function spendText(spend) {
  if (!spend?.length) return null
  const local = spend.map(e => money(e.local, e.currency)).join(' + ')
  if (spend.every(e => e.currency === 'GBP')) return local
  return `${local} (${money(spend.reduce((t, e) => t + e.gbp, 0), 'GBP')})`
}

const num = (v, d = 0) => (v == null ? null : Number(v).toLocaleString('en-GB', { maximumFractionDigits: d }))

export function placeLine(s) {
  return [s?.city, s?.country].filter(Boolean).join(', ')
}

/** Plain-text facts for one day, used to seed Trevor's interview and the draft. */
export function factsText(summary, detail) {
  const s = summary || {}
  const L = [`Date: ${fmtDay(s.date)}`]
  if (placeLine(s)) L.push(`Place: ${placeLine(s)}`)
  if (s.was_in_transit) L.push('A travelling day (flight or timezone change).')
  if (s.steps != null) L.push(`Steps: ${num(s.steps)}${s.distance_km != null ? `, distance ${num(s.distance_km, 1)} km` : ''}`)
  const spend = spendText(detail?.spend ?? s.spend)
  if (spend) L.push(`Spend: ${spend}${s.transaction_count ? ` across ${s.transaction_count} transactions` : ''}`)
  if (s.photo_count) L.push(`Photos taken: ${s.photo_count}`)
  const w = weatherText(s.weathercode)
  if (s.temp_max_c != null || w) L.push(`Weather: ${[s.temp_max_c != null ? `max ${num(s.temp_max_c)}°C` : null, w].filter(Boolean).join(', ')}`)
  if (s.sleep_hours != null) L.push(`Sleep: ${num(s.sleep_hours, 1)} h`)
  if (s.avg_valence != null) L.push(`Mood check-in average: ${num(s.avg_valence, 2)} (-1 to 1)`)
  if (detail) {
    const v = (detail.visits || []).filter(x => x.label).map(x => `${x.label}${x.duration_mins ? ` (${x.duration_mins} min)` : ''}`)
    if (v.length) L.push(`Known places visited: ${v.join(', ')}`)
    const t = (detail.transactions || []).slice(0, 8)
      .map(x => `${x.merchant || x.description || 'unknown'} ${moneyBoth(Math.abs(x.amount), x.currency, Math.abs(x.amount_gbp))}${x.category ? ` [${x.category}]` : ''}`)
    if (t.length) L.push(`Spending: ${t.join('; ')}`)
    const f = (detail.flights || []).map(x => `${x.origin_iata || x.origin_city} → ${x.destination_iata || x.destination_city}`)
    if (f.length) L.push(`Flights: ${f.join(', ')}`)
  }
  return L.join('\n')
}

// ---- interview protocol -------------------------------------------------------
// Trevor's replies may carry <PLAN>...</PLAN> (private question plan, shown in the checked panel)
// and <NOTE place_id="N">...</NOTE> (a lasting fact about a known place, saved only if confirmed).

export function parseReply(text) {
  const plan = (text.match(/<PLAN>([\s\S]*?)<\/PLAN>/) || [])[1]?.trim() ?? null
  const notes = [...text.matchAll(/<NOTE\s+place_id="(\d+)">([\s\S]*?)<\/NOTE>/g)]
    .map(m => ({ placeId: Number(m[1]), text: m[2].trim() }))
  const clean = text.replace(/<PLAN>[\s\S]*?<\/PLAN>/g, '').replace(/<NOTE[\s\S]*?<\/NOTE>/g, '').trim()
  return { plan, notes, clean }
}

export const combineBriefs = (briefs) => briefs.map(b => b.text).join('\n\n=====\n\n')
