// Pure helpers for the photo comment box and the lightbox keys (kept free of React so node:test can run them).

export const COMMENT_MAX = 500

/** True for elements where arrow keys belong to the user typing (and not to the photo viewer). */
export function isTypingTarget(el) {
  if (!el) return false
  if (el.isContentEditable) return true
  const tag = String(el.tagName || '').toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

/**
 * What a keydown means for the lightbox: 'prev' | 'next' | 'close' | null.
 * Arrow keys are ignored while typing; Escape while typing only leaves the field (returns 'blur').
 */
export function keyAction(e) {
  const typing = isTypingTarget(e.target)
  if (e.key === 'Escape') return typing ? 'blur' : 'close'
  if (typing || e.altKey || e.ctrlKey || e.metaKey) return null
  if (e.key === 'ArrowRight') return 'next'
  if (e.key === 'ArrowLeft') return 'prev'
  return null
}

/**
 * Listen for the viewer keys on `target` (the window) in the CAPTURE phase, so nothing underneath (the day's map, a
 * focused button) can swallow an arrow key first. Returns the function that removes the listener.
 */
export function attachLightboxKeys(target, { onPrev, onNext, onClose, onBlur }) {
  const handler = (e) => {
    const action = keyAction(e)
    if (!action) return
    e.preventDefault()
    e.stopPropagation()
    if (action === 'next') onNext()
    else if (action === 'prev') onPrev()
    else if (action === 'close') onClose()
    else if (action === 'blur') onBlur?.(e.target)
  }
  target.addEventListener('keydown', handler, true)
  return () => target.removeEventListener('keydown', handler, true)
}

/** The state of the comment form for a photo and the text being edited. */
export function commentForm(photo, draft, draftShared) {
  const saved = photo?.comment ?? ''
  const savedShared = Boolean(photo?.comment_trevor)
  const text = draft ?? saved
  const shared = draftShared ?? savedShared
  const trimmed = text.trim()
  const hidden = Boolean(photo?.hidden)
  return {
    text, shared: trimmed ? shared : false,
    remaining: COMMENT_MAX - text.length,
    tooLong: text.length > COMMENT_MAX,
    dirty: trimmed !== saved.trim() || (trimmed ? shared !== savedShared : false),
    canShare: Boolean(trimmed) && !hidden,
    // What Trevor can actually read right now (the server enforces the same rule).
    trevorReads: Boolean(trimmed) && shared && !hidden,
    shareNote: hidden ? 'This photo is hidden, so Trevor can never read its comment.'
      : !trimmed ? 'Write a comment to choose whether Trevor can read it.'
      : shared ? 'Trevor can read this comment.' : 'Only you can see this comment.',
  }
}
