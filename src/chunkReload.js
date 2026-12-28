// A deploy replaces the hashed build files, so a tab opened before it can ask for a page file that no longer exists.
// Reloading picks up the new index.html. Once a minute at most, so a file that is really broken cannot loop.
const KEY = 'tn-chunk-reload'
const GAP_MS = 60_000

export function reloadOnce({
  storage = window.sessionStorage,
  now = Date.now(),
  online = window.navigator.onLine,
  reload = () => window.location.reload(),
} = {}) {
  if (!online) return false
  try {
    if (now - Number(storage.getItem(KEY) || 0) < GAP_MS) return false
    storage.setItem(KEY, String(now))
  } catch {
    return false      // no storage means no way to stop a loop
  }
  reload()
  return true
}
