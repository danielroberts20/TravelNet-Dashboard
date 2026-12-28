import { useState, useEffect, useRef, useCallback } from 'react'
import { API_BASE } from '../api'
import { TURNSTILE_SITEKEY, DOCS_LINK } from '../demo'
import { REASON_TEXT } from '../demoErrors'

// Demo build only (see App.jsx). Shows a start screen until the visitor has a live demo session, a screen when the
// session's limits run out, and a slim banner while it is active. The server enforces every limit; this only displays.

const card = {
  width: '440px', maxWidth: '92vw', background: 'var(--surface)', border: '1px solid var(--border)',
  borderRadius: '8px', padding: '32px',
}
// width: 100% because <body> is a flex row and #root is display: contents, so without it the wrapper shrinks to its card.
const wrap = { background: 'var(--bg)', minHeight: '100vh', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }

async function sessionInfo() {
  const r = await fetch(API_BASE + '/demo/session', { credentials: 'include', cache: 'no-store' })
  return r.json()
}

function useTurnstile(enabled) {
  const [token, setToken] = useState('')
  const box = useRef(null)
  useEffect(() => {
    if (!enabled || !TURNSTILE_SITEKEY) return
    let widget
    function draw() {
      if (box.current && window.turnstile && widget === undefined) {
        widget = window.turnstile.render(box.current, { sitekey: TURNSTILE_SITEKEY, callback: setToken, 'expired-callback': () => setToken('') })
      }
    }
    if (window.turnstile) draw()
    else {
      const s = document.createElement('script')
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      s.async = true
      s.onload = draw
      document.head.appendChild(s)
    }
    return () => { if (widget !== undefined && window.turnstile) window.turnstile.remove(widget) }
  }, [enabled])
  return { token, box, needed: Boolean(TURNSTILE_SITEKEY) }
}

function StartScreen({ onStarted, ended }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { token, box, needed } = useTurnstile(true)

  async function start() {
    setBusy(true); setError('')
    try {
      const r = await fetch(API_BASE + '/demo/start', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ turnstile: token }),
      })
      const d = await r.json().catch(() => ({}))
      if (r.ok) onStarted(d)
      else setError(d.error || `Could not start (${r.status})`)
    } catch {
      setError('Could not reach the demo server. It may be waking up; try again in a minute.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={wrap}>
      <div style={card}>
        <div style={{ fontFamily: 'var(--mono)', fontSize: '18px', fontWeight: 600, color: 'var(--text-hi)' }}>TravelNet demo</div>
        <div style={{ fontSize: '12px', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--text-dim)', margin: '4px 0 20px' }}>
          {ended ? 'Session ended' : 'Interactive preview'}
        </div>
        {ended ? (
          <p style={{ color: 'var(--text)', fontSize: '14px', lineHeight: 1.5 }}>
            {REASON_TEXT[ended] || 'The demo session has ended.'} You can start a new one.
          </p>
        ) : (
          <p style={{ color: 'var(--text)', fontSize: '14px', lineHeight: 1.5 }}>
            This is the real TravelNet dashboard running on <b>invented data</b>: a made-up trip, made-up logs and a made-up
            Raspberry Pi. It is <b>read-only</b>, so nothing you click changes anything. A session lasts 20 minutes.
          </p>
        )}
        {needed && <div ref={box} style={{ margin: '16px 0', minHeight: '65px' }} />}
        {error && <div style={{ color: 'var(--red)', fontSize: '13px', margin: '8px 0' }}>{error}</div>}
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '12px' }}>
          <button className="btn btn-primary" onClick={start} disabled={busy || (needed && !token)}>
            {busy ? 'Starting…' : ended ? 'Start a new session' : 'Start demo'}
          </button>
          {DOCS_LINK && <a href={DOCS_LINK} className="btn btn-ghost" target="_blank" rel="noopener noreferrer">Read the docs</a>}
        </div>
      </div>
    </div>
  )
}

function Waking({ onReady }) {
  useEffect(() => {
    let stop = false
    async function poll() {
      while (!stop) {
        try { const d = await sessionInfo(); if (!stop) { onReady(d); return } } catch { /* still waking */ }
        await new Promise(r => setTimeout(r, 4000))
      }
    }
    poll()
    return () => { stop = true }
  }, [onReady])
  return (
    <div style={wrap}>
      <div style={{ ...card, textAlign: 'center' }}>
        <div style={{ fontFamily: 'var(--mono)', color: 'var(--text-hi)' }}>Waking the demo server…</div>
        <p style={{ color: 'var(--text-dim)', fontSize: '13px' }}>The free server sleeps when idle. This takes up to a minute.</p>
      </div>
    </div>
  )
}

function Banner({ secondsLeft }) {
  const m = Math.floor(secondsLeft / 60), s = String(secondsLeft % 60).padStart(2, '0')
  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, height: '30px', zIndex: 400, display: 'flex', alignItems: 'center',
      justifyContent: 'center', gap: '16px', background: 'var(--surface)', borderBottom: '1px solid var(--border2)',
      fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-dim)',
    }}>
      <span>DEMO · invented data · read-only</span>
      <span>{m}:{s} left</span>
      {DOCS_LINK && <a href={DOCS_LINK} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent, var(--text-hi))' }}>docs</a>}
    </div>
  )
}

export default function DemoGate({ children }) {
  const [phase, setPhase] = useState('waking')   // waking | start | active | ended
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')

  const apply = useCallback((d) => {
    if (d && d.active) { setSecondsLeft(d.seconds_left); setPhase('active') }
    else if (d && d.ended) { setReason(d.ended); setPhase('ended') }
    else setPhase('start')
  }, [])

  useEffect(() => {
    const onNo = () => setPhase('start')
    const onLimit = (e) => { setReason(e.detail?.reason || ''); setPhase('ended') }
    const onRead = () => { setNote('Demo: nothing was changed (this demo is read-only)'); setTimeout(() => setNote(''), 4000) }
    const onRate = () => { setNote('Slow down a little: too many requests'); setTimeout(() => setNote(''), 4000) }
    window.addEventListener('demo:no_session', onNo)
    window.addEventListener('demo:limit_reached', onLimit)
    window.addEventListener('demo:read_only', onRead)
    window.addEventListener('demo:rate_limited', onRate)
    return () => {
      window.removeEventListener('demo:no_session', onNo); window.removeEventListener('demo:limit_reached', onLimit)
      window.removeEventListener('demo:read_only', onRead); window.removeEventListener('demo:rate_limited', onRate)
    }
  }, [])

  // Countdown while active; re-sync with the server every 30 s (it is the source of truth).
  useEffect(() => {
    if (phase !== 'active') return
    document.body.style.paddingTop = '30px'
    document.documentElement.style.setProperty('--demo-h', '30px')
    const tick = setInterval(() => setSecondsLeft(s => Math.max(0, s - 1)), 1000)
    const sync = setInterval(() => { sessionInfo().then(apply).catch(() => {}) }, 30000)
    return () => { clearInterval(tick); clearInterval(sync); document.body.style.paddingTop = ''; document.documentElement.style.removeProperty('--demo-h') }
  }, [phase, apply])

  useEffect(() => { if (phase === 'active' && secondsLeft === 0) { setReason('time'); setPhase('ended') } }, [phase, secondsLeft])

  if (phase === 'waking') return <Waking onReady={apply} />
  if (phase === 'start') return <StartScreen onStarted={apply} />
  if (phase === 'ended') return <StartScreen onStarted={apply} ended={reason || 'unknown'} />
  return (
    <>
      <Banner secondsLeft={secondsLeft} />
      {children}
      {note && (
        <div style={{ position: 'fixed', bottom: 'calc(var(--bar-h, 0px) + 20px)', left: '50%', transform: 'translateX(-50%)', background: 'var(--surface)',
          border: '1px solid var(--border2)', borderRadius: '6px', padding: '10px 16px', fontFamily: 'var(--mono)',
          fontSize: '12px', color: 'var(--text-hi)', zIndex: 500 }}>{note}</div>
      )}
    </>
  )
}
