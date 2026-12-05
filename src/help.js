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
