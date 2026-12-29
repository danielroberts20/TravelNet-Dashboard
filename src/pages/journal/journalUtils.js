// Shared helpers for the Journal pages. The words on the day cards and entries come from the server (journal_pages.py).
import { API_BASE, apiFetch } from '../../api'
import { dayLabel } from '../../time'

export const MAX_ENTRY_DAYS = 14   // mirrors TravelNet's MAX_COVERS_DAYS

export const thumbUrl = (id) => `${API_BASE}/api/photos/${id}/thumb`
export const fullUrl = (id) => `${API_BASE}/api/photos/${id}/full`

// Always with the year, as the server writes it ("Sat 12 Dec 2026"): these go into Trevor's draft and interview.
export const dayTitle = (iso) => dayLabel(iso, 0)

export function fmtSpan(start, end) {
  return !end || start === end ? dayTitle(start) : `${dayTitle(start)} → ${dayTitle(end)}`
}

export function dayCount(start, end) {
  return Math.round((new Date(end + 'T00:00:00Z') - new Date(start + 'T00:00:00Z')) / 86400000) + 1
}

/** A write. Returns the answer; throws an Error with words fit to show. */
export async function send(path, method = 'POST', body) {
  const resp = await apiFetch(path, {
    method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const data = await resp.json().catch(() => ({}))
  if (resp.ok) return data
  if (data?.detail?.error === 'compute_warming_up') throw new Error("Trevor's compute is warming up. Try again in a minute.")
  const detail = typeof data?.detail === 'string' ? data.detail : null
  throw new Error(detail || data?.error || `Error ${resp.status}`)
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
