// Pure helpers for the "Recent actions" panel (components/hub/RecentActions.jsx).

export const RECENT_STEP = 20

export const recentUrl = (domain, limit) => `/api/review-queue/recent?domain=${domain}&limit=${limit}`

/** Where Undo posts for one entry: a single card answer, a bulk apply, or a spot check answer. */
export function undoPath(entry) {
  if (entry.kind === 'batch') return `/api/review-queue/bulk/${entry.id}/undo`
  if (entry.kind === 'category') return `/api/review-queue/category-answers/${entry.id}/undo`
  return `/api/review-queue/actions/${entry.id}/undo`
}

/** [what to say after an undo, whether to say it as a warning]. A rule stays on after its work is undone. */
export function recentUndoText(entry, res) {
  if (entry.kind === 'batch') {
    const n = res.undone || 0
    const failed = (res.failed || []).length
    return [`Undone ${n} item${n === 1 ? '' : 's'}${failed ? `; ${failed} changed since and were left alone` : ''}`, failed > 0]
  }
  if (entry.rule) return ['Undone. The rule is still on for new cards.', false]
  return ['Undone', false]
}
