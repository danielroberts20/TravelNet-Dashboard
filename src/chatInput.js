// Pure helpers for the Trevor chat box (kept free of React so node:test can run them).

export const CHAT_MAX_HEIGHT = 180      // px; taller text scrolls inside the box

/** Enter sends; Shift+Enter (or Alt+Enter) adds a new line. Never while an IME is composing a character. */
export function isSendKey(e) {
  return e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing && e.keyCode !== 229
}

/** The height a growing text box should have: its content, but at most `max` (then it scrolls) and at least `min`. */
export function fitHeight(scrollHeight, min = 38, max = CHAT_MAX_HEIGHT) {
  const h = Number(scrollHeight) || 0
  return Math.max(min, Math.min(h, max))
}
