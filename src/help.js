// Pure helpers for the "Ask the docs" help box (tested in tests/js/help.test.mjs).
// The box relays to Trevor's docs-only route: answers come from the public documentation, never from the owner's data.

export const HELP_MAX = 1000

export function validQuestion(q) {
  const t = String(q ?? '').trim()
  return t.length > 0 && t.length <= HELP_MAX
}

// Keep only well-formed http(s) source links, once each, in order.
export function cleanSources(sources) {
  const seen = new Set()
  const out = []
  for (const s of Array.isArray(sources) ? sources : []) {
    const url = String(s?.url ?? '')
    if (!/^https?:\/\//.test(url) || seen.has(url)) continue
    seen.add(url)
    out.push({ title: String(s?.title || url), url })
  }
  return out
}

// The last few turns, in the shape the route accepts (it keeps at most 10).
export function historyFor(turns, max = 10) {
  return (Array.isArray(turns) ? turns : [])
    .filter(t => t && (t.role === 'user' || t.role === 'assistant') && t.content)
    .slice(-max)
    .map(t => ({ role: t.role, content: String(t.content) }))
}

// Starter questions for an empty panel: how the system works, never the owner's data.
export const HELP_STARTERS = [
  'How are backups made, and how would I restore one?',
  'How does Trevor keep hidden photos private?',
  'How are the ML correlations computed?',
  'What does the Watchdog do when the API stops answering?',
]

export const HELP_STORAGE_KEY = 'help-chat'

// Turns as stored and shown: {role: 'user', content} or {role: 'assistant', content, sources: [{title, url}]}.
export function cleanTurns(turns) {
  return (Array.isArray(turns) ? turns : [])
    .filter(t => t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string')
    .filter(t => t.role === 'assistant' || t.content.trim())
    .map(t => (t.role === 'user' ? { role: 'user', content: t.content } : { role: 'assistant', content: t.content, sources: cleanSources(t.sources) }))
    .slice(-60)
}

export function loadTurns(storage) {
  try { return cleanTurns(JSON.parse(storage?.getItem(HELP_STORAGE_KEY) || '[]')) } catch { return [] }
}

export function saveTurns(storage, turns) {
  try {
    const t = cleanTurns(turns)
    if (t.length) storage?.setItem(HELP_STORAGE_KEY, JSON.stringify(t))
    else storage?.removeItem(HELP_STORAGE_KEY)
  } catch { /* not kept */ }
}

// Retry: drop the last answer (if any) and return the question that produced it.
export function retryTurn(turns) {
  const t = cleanTurns(turns)
  let i = t.length - 1
  if (i >= 0 && t[i].role === 'assistant') i -= 1
  if (i < 0 || t[i].role !== 'user') return null
  return { turns: t.slice(0, i), question: t[i].content }
}

// Doc sources in the shape the shared Sources list draws.
export const asDocSources = sources => cleanSources(sources).map(s => ({ kind: 'doc', ...s }))
