import { useRef, useState } from 'react'
import { Modal } from '../Modal'
import { REVIEW_KEYS, isTyping, swipeVerdict } from '../../reviewCard'

export { isTyping }

/** The cheat sheet: opened with ?, closed with Esc or the button. */
export function KeysHelp({ open, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" width="460px">
      <table className="rv-keys-table">
        <tbody>
          {REVIEW_KEYS.map(([k, d]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}
        </tbody>
      </table>
      <p className="dim" style={{ fontSize: 12, marginBottom: 0 }}>
        On a phone: swipe a card right to do the suggestion, left to dismiss. Every action has an Undo for ten seconds, and the card's History keeps the rest.
      </p>
      <div style={{ marginTop: 12 }}><button className="btn btn-primary btn-sm" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

/** One line under the view tabs; hidden on touch screens, where there is no keyboard. */
export function KeysHint({ mode, onHelp }) {
  return (
    <div className="rv-keys-hint dim" aria-live="polite">
      {mode === 'dismiss'
        ? 'Dismiss: press 1 to 6 for the reason, Esc to cancel'
        : mode === 'snooze'
          ? 'Snooze: 1 = one day, 7 = seven days, u = until the next upload, Esc to cancel'
          : <>j/k move · a apply · d dismiss · s snooze · e edit · x tick · u undo · <button className="rv-link" onClick={onHelp}>? all keys</button></>}
    </div>
  )
}

/**
 * Wraps a card so a finger can swipe it: right = the suggestion, left = dismiss. Only touches count (a mouse drag
 * selects text), forms and tables keep their own scrolling, and the card follows the finger a little as it goes.
 */
export function Swipeable({ onSwipe, disabled, rightHint, leftHint, children }) {
  const start = useRef(null)
  const [dx, setDx] = useState(0)

  const onStart = (e) => {
    if (disabled || e.touches.length !== 1 || isTyping(e.target) || e.target.closest('.rv-panel, .rv-edit, .rv-hist, button, a')) { start.current = null; return }
    start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  const onMove = (e) => {
    if (!start.current) return
    const mx = e.touches[0].clientX - start.current.x
    const my = e.touches[0].clientY - start.current.y
    setDx(swipeVerdict(mx, my, 20) ? Math.max(-140, Math.min(140, mx)) : 0)
  }
  const onEnd = (e) => {
    const s = start.current
    start.current = null
    const t = e.changedTouches && e.changedTouches[0]
    setDx(0)
    if (!s || !t) return
    const dir = swipeVerdict(t.clientX - s.x, t.clientY - s.y)
    if (dir) onSwipe(dir)
  }
  const cls = dx > 40 ? ' swipe-right' : dx < -40 ? ' swipe-left' : ''
  return (
    <div className={`rv-swipe${cls}`} data-hint={dx > 40 ? rightHint : dx < -40 ? leftHint : ''}
         style={dx ? { transform: `translateX(${dx * 0.45}px)` } : undefined}
         onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={() => { start.current = null; setDx(0) }}>
      {children}
    </div>
  )
}
