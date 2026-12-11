import { useCallback, useEffect, useRef, useState } from 'react'
import { Card } from './Card'
import { apiFetch, apiJson } from '../api'
import { useTime } from '../contexts/TimeContext'
import { POLL_MS, describeComputePc, leaseHint, progressStatus, shutdownKind, transitionProgress, validLeaseHours } from '../computePc'

// The GPU PC's power state and controls. TravelNet owns the policy (24 h after a wake, leases, the power guard on the
// PC); this card shows it and relays Wake / Keep on / End lease / Shut down.
export default function ComputePcCard() {
  const { fmt: timeFmt } = useTime()
  const [state, setState] = useState(null)
  const [hours, setHours] = useState('4')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [transition, setTransition] = useState(null)   // { kind: 'wake' | 'shutdown' | 'shutdown_requested', started: ms }
  const [now, setNow] = useState(Date.now())

  const [updatedAt, setUpdatedAt] = useState(null)
  const inflight = useRef(false)

  // One request at a time: at this pace a slow answer must not pile up behind the next ask.
  const load = useCallback(() => {
    if (inflight.current) return Promise.resolve()
    inflight.current = true
    return apiJson('/api/compute/state')
      .then(s => { setState(s); setUpdatedAt(Date.now()) })
      .catch(() => setState({ error: 'Unavailable' }))
      .finally(() => { inflight.current = false })
  }, [])
  useEffect(() => { load() }, [load])

  // Refresh every 2 s (1.5 s while a wake or shutdown is in progress, and tick the bar every second). The next ask is
  // scheduled when the last answer arrives, nothing is asked while the tab is hidden, and coming back refreshes at once.
  useEffect(() => {
    let timer = null, stopped = false
    const every = transition ? POLL_MS.transition : POLL_MS.idle
    const run = async () => {
      if (stopped) return
      if (document.visibilityState === 'visible') await load()
      if (!stopped) timer = setTimeout(run, every)
    }
    const onVisible = () => { if (document.visibilityState === 'visible') { clearTimeout(timer); run() } }
    document.addEventListener('visibilitychange', onVisible)
    timer = setTimeout(run, every)
    const tick = transition ? setInterval(() => setNow(Date.now()), 1000) : null
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); if (tick) clearInterval(tick) }
  }, [load, transition])

  const d = describeComputePc(state, transition ? now : Date.now(), ms => timeFmt(ms))
  const progress = transition ? transitionProgress(transition.kind, transition.started, now, progressStatus(transition.kind, d)) : null

  // Finished: show the full bar briefly, then clear it. Timed out: leave the message up for a minute.
  useEffect(() => {
    if (progress?.done || progress?.timedOut) {
      const t = setTimeout(() => setTransition(null), progress.done ? 2500 : 60000)
      return () => clearTimeout(t)
    }
  }, [progress?.done, progress?.timedOut])

  if (d.status === 'loading') return null

  const act = async (label, url, options, kind = null) => {
    setBusy(true); setMessage(null)
    try {
      const resp = await apiFetch(url, { headers: { 'Content-Type': 'application/json' }, ...options })
      const body = await resp.json().catch(() => ({}))
      const k = typeof kind === 'function' ? kind(body) : kind
      if (resp.ok && k) { setTransition({ kind: k, started: Date.now() }); setNow(Date.now()) }
      setMessage(resp.ok ? (kind ? null : { tone: 'ok', text: `${label}: done` })
        : { tone: 'err', text: `${label}: ${body.error || body.detail || 'HTTP ' + resp.status}` })
    } catch (e) {
      setMessage({ tone: 'err', text: `${label}: ${e.message}` })
    }
    setBusy(false)
    setTimeout(load, 1500)
  }

  const statusColor = { on: 'var(--green)', off: 'var(--text-dim)', unknown: 'var(--yellow)' }[d.status]
  const toneColor = { warn: 'var(--yellow)', dim: 'var(--text-dim)', normal: 'var(--text-hi)' }
  const okHours = validLeaseHours(hours, d.maxLeaseHours)

  return (
    <>
      <div style={{ marginBottom: '8px' }}><span className="card-title">Compute PC</span></div>
      <Card style={{ marginBottom: '24px' }}>
        <div className="grid grid-3" style={{ marginBottom: '10px' }}>
          <div><div className="stat-label">State</div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '20px', color: statusColor }}>{d.statusText}</div>
            {updatedAt && <div className="dim" style={{ fontSize: '10px' }}>live · checked {new Date(updatedAt).toLocaleTimeString()}</div>}</div>
          <div><div className="stat-label">Last TravelNet wake</div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--text-hi)', marginTop: '6px' }}>{d.woken}</div></div>
          <div><div className="stat-label">Power guard</div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--text-hi)', marginTop: '6px' }}>{d.guard}</div></div>
        </div>
        {d.deadline && <div style={{ fontSize: '12px', color: toneColor[d.deadline.tone], marginBottom: '4px' }}>{d.deadline.text}</div>}
        {d.leaseText && <div style={{ fontSize: '12px', color: 'var(--text-dim)', marginBottom: '12px' }}>{d.leaseText}</div>}
        {!d.leaseText && <div style={{ marginBottom: '12px' }} />}
        {progress && (
          <div style={{ marginBottom: '12px' }} role="status" aria-live="polite">
            <div className="progress-bar-bg" style={{ height: '6px' }}>
              <div className={`progress-bar-fill${progress.timedOut ? ' warn' : ''}`}
                style={{ width: progress.pct + '%', transition: 'width 0.9s linear' }} />
            </div>
            <div style={{ fontSize: '11px', marginTop: '4px', color: progress.timedOut ? 'var(--yellow)' : progress.done ? 'var(--green)' : 'var(--text-dim)' }}>
              {progress.text}
            </div>
          </div>
        )}
        {d.error && <div style={{ fontSize: '12px', color: 'var(--yellow)', marginBottom: '8px' }}>TravelNet: {d.error}</div>}

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !d.canWake || (transition && !progress?.done)}
            onClick={() => act('Wake', '/api/compute/wake', { method: 'POST' }, 'wake')}>Wake</button>
          <span style={{ fontSize: '12px', color: 'var(--text-dim)' }}>Keep on for</span>
          <input type="number" min="1" max={d.maxLeaseHours} value={hours} onChange={e => setHours(e.target.value)}
            aria-label="Hours" style={{ width: '64px' }} />
          <span style={{ fontSize: '12px', color: 'var(--text-dim)' }}>h</span>
          <input type="text" maxLength={200} placeholder="reason (optional)" value={reason}
            onChange={e => setReason(e.target.value)} aria-label="Reason" style={{ width: '180px' }} />
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !okHours}
            onClick={() => act('Keep on', '/api/compute/lease', { method: 'POST', body: JSON.stringify({ hours: Number(hours), reason }) })}>Keep on</button>
          {d.hasLease && <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
            onClick={() => act('End lease', '/api/compute/lease', { method: 'DELETE' })}>End lease</button>}
          <button type="button" className="btn btn-danger btn-sm" disabled={busy || !d.canShutdown || (transition && !progress?.done)}
            onClick={() => { if (window.confirm('Shut the compute PC down now?')) act('Shut down', '/api/compute/shutdown', { method: 'POST' }, shutdownKind) }}>Shut down</button>
        </div>
        <div style={{ fontSize: '11px', marginTop: '6px', color: d.status === 'on' ? 'var(--text-dim)' : 'var(--yellow)' }}>
          {leaseHint(d.status)}
        </div>
        {message && <div style={{ fontSize: '12px', marginTop: '8px', color: message.tone === 'ok' ? 'var(--green)' : 'var(--red)' }}>{message.text}</div>}
      </Card>
    </>
  )
}
