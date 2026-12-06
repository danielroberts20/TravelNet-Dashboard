// The Trevor page's conversation, kept in this browser tab (sessionStorage): survives a refresh, gone when the tab
// closes. Pure helpers, so node:test covers them (tests/js/trevorChat.test.mjs).
//
// A message is {role: 'user', content} or {role: 'assistant', content, steps, sources, figures}. Only role and
// content go back to Trevor as history; steps, sources and figures are for showing how a reply was reached.

export const STORAGE_KEY = 'trevor-chat:main'
export const CREATIVITY_KEY = 'trevor-creativity'
export const CREATIVITY_DEFAULT = 5
export const HISTORY_MAX = 20          // messages sent back to Trevor (the latest ones)
export const STORED_MAX = 200          // messages kept in the tab

export const STARTERS = [
  { label: 'How have I been feeling lately?', hint: 'Journal and mood' },
  { label: 'Chart my spending per week over the last two months', hint: 'A chart from your data' },
  { label: 'Show me photos from beaches or lakes', hint: 'Photo search' },
  { label: 'Which places have I spent the most time in?', hint: 'Places and visits' },
]

const TOOL_LABELS = {
  query_db: 'Database',
  search_journal: 'Journal search',
  search_photos: 'Photo search',
  search_docs: 'Docs search',
  create_figure: 'Chart',
}

export function toolLabel(tool) {
  return TOOL_LABELS[tool] || String(tool || 'Tool')
}

const list = v => (Array.isArray(v) ? v : [])
const str = v => (typeof v === 'string' ? v : '')

function cleanMessage(m) {
  if (!m || (m.role !== 'user' && m.role !== 'assistant')) return null
  const content = str(m.content)
  if (m.role === 'user') return content.trim() ? { role: 'user', content } : null
  return {
    role: 'assistant', content,
    steps: list(m.steps).filter(s => s && typeof s === 'object'),
    sources: list(m.sources).filter(s => s && typeof s === 'object' && s.kind),
    figures: list(m.figures).filter(f => f && typeof f === 'object' && Array.isArray(f.points)),
  }
}

export function cleanMessages(messages) {
  return list(messages).map(cleanMessage).filter(Boolean).slice(-STORED_MAX)
}

// What Trevor gets as history: the latest HISTORY_MAX messages, role and text only.
export function historyForApi(messages, max = HISTORY_MAX) {
  return cleanMessages(messages).map(m => ({ role: m.role, content: m.content })).slice(-max)
}

// The reply from /api/trevor/chat, as an assistant message. Older servers send only response (or reply).
export function replyMessage(data) {
  return cleanMessage({
    role: 'assistant', content: str(data?.response) || str(data?.reply),
    steps: data?.steps, sources: data?.sources, figures: data?.figures,
  })
}

// Retry: drop the last reply (if any) and return the question that produced it.
export function retryFrom(messages) {
  const ms = cleanMessages(messages)
  let i = ms.length - 1
  if (i >= 0 && ms[i].role === 'assistant') i -= 1
  if (i < 0 || ms[i].role !== 'user') return null
  return { messages: ms.slice(0, i), question: ms[i].content }
}

// "3 lookups · 1 chart · 4 sources" for the collapsed "How Trevor answered" row; null when there is nothing to show.
export function workSummary(m) {
  if (!m || m.role !== 'assistant') return null
  const lookups = list(m.steps).filter(s => s.tool !== 'create_figure').length
  const charts = list(m.figures).length
  const sources = list(m.sources).length
  const parts = []
  if (lookups) parts.push(`${lookups} lookup${lookups === 1 ? '' : 's'}`)
  if (charts) parts.push(`${charts} chart${charts === 1 ? '' : 's'}`)
  if (sources) parts.push(`${sources} source${sources === 1 ? '' : 's'}`)
  return parts.length ? parts.join(' · ') : null
}

export function loadMessages(storage) {
  try {
    return cleanMessages(JSON.parse(storage?.getItem(STORAGE_KEY) || '[]'))
  } catch {
    return []
  }
}

export function saveMessages(storage, messages) {
  try {
    const ms = cleanMessages(messages)
    if (ms.length) storage?.setItem(STORAGE_KEY, JSON.stringify(ms))
    else storage?.removeItem(STORAGE_KEY)
  } catch { /* full or unavailable storage: the conversation just isn't kept */ }
}

export function clampCreativity(v) {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(10, Math.max(0, n)) : CREATIVITY_DEFAULT
}

export function loadCreativity(storage) {
  try {
    const v = storage?.getItem(CREATIVITY_KEY)
    return v == null ? CREATIVITY_DEFAULT : clampCreativity(v)
  } catch {
    return CREATIVITY_DEFAULT
  }
}

// "12 s", "1 min 05 s" for the waiting indicator.
export function elapsedLabel(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`
}

// An error reply from /api/trevor/chat: compute warming up, or a message to show.
export function chatError(status, data) {
  if (data?.detail?.error === 'compute_warming_up') return { warming: true, message: null }
  const msg = data?.detail?.message || (typeof data?.detail === 'string' ? data.detail : null) || data?.error
  return { warming: false, message: msg || `Trevor answered with HTTP ${status}` }
}
