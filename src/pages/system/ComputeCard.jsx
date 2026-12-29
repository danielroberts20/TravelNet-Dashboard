import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch, apiJson } from '../../api'
import { Time } from '../../components/Time'
import { POLL_MS, progressStatus, shutdownKind, transitionProgress, validLeaseHours } from '../../computePc'
import { Bar, Button, Card, Field, Pill, Skeleton } from '../../ui'
import { tone } from './common'

// "Shuts down in 4 h, at <time> (lease)": the server sends the words around the moment.
const Sentence = ({ part }) => (
  <>{part.text}{part.at && <> <Time value={part.at} /></>}{part.note && ` (${part.note})`}</>
)

/** The GPU PC's power state and controls. TravelNet owns the policy; this card shows it and relays the buttons. */
export default function ComputeCard() {
  const [state, setState] = useState(null)
  const [failed, setFailed] = useState(false)
  const [hours, setHours] = useState('4')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [transition, setTransition] = useState(null)   // { kind, started: ms }
  const [now, setNow] = useState(Date.now())
  const [updatedAt, setUpdatedAt] = useState(null)
  const inflight = useRef(false)

  // One request at a time: at this pace a slow answer must not pile up behind the next ask.
  const load = useCallback(() => {
    if (inflight.current) return Promise.resolve()
    inflight.current = true
    return apiJson('/api/v1/system/compute')
      .then((s) => { if (s.error && !s.status) throw new Error(s.error); setState(s); setFailed(false); setUpdatedAt(new Date().toISOString()) })
      .catch(() => setFailed(true))
      .finally(() => { inflight.current = false })
  }, [])
  useEffect(() => { load() }, [load])

  // The next ask is scheduled when the last answer arrives, nothing is asked while the tab is hidden, and coming back
  // refreshes at once. During a wake or shutdown it asks faster and the bar ticks every second.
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

  const progress = transition && state
    ? transitionProgress(state.transitions[transition.kind], transition.started, now, progressStatus(transition.kind, state))
    : null

  // Finished: show the full bar briefly, then clear it. Timed out: leave the message up for a minute.
  useEffect(() => {
    if (progress?.done || progress?.timedOut) {
      const t = setTimeout(() => setTransition(null), progress.done ? 2500 : 60000)
      return () => clearTimeout(t)
    }
  }, [progress?.done, progress?.timedOut])

  const act = async (label, url, options, kind = null) => {
    setBusy(true); setMessage(null)
    try {
      const resp = await apiFetch(url, { headers: { 'Content-Type': 'application/json' }, ...options })
      const body = await resp.json().catch(() => ({}))
      const k = typeof kind === 'function' ? kind(body) : kind
      if (resp.ok && k) { setTransition({ kind: k, started: Date.now() }); setNow(Date.now()) }
      setMessage(resp.ok ? (kind ? null : { tone: 'green', text: `${label}: done` })
        : { tone: 'red', text: `${label}: ${body.error || body.detail || 'HTTP ' + resp.status}` })
    } catch (e) {
      setMessage({ tone: 'red', text: `${label}: ${e.message}` })
    }
    setBusy(false)
    setTimeout(load, 1500)
  }

  if (!state) {
    return (
      <Card title="Compute PC">
        {failed ? <p className="tn-note tn-tone-red">The Compute PC could not be read.</p> : <><Skeleton /><Skeleton width="70%" /></>}
      </Card>
    )
  }
  const moving = transition && !progress?.done
  return (
    <Card title="Compute PC" aside={<Pill tone={tone(state.tone)}>{state.status_text}</Pill>}>
      {state.deadline && <p className={state.deadline.status ? `tn-tone-text tn-tone-${tone(state.deadline.status)}` : undefined}><Sentence part={state.deadline} /></p>}
      {state.lease && <p><Sentence part={state.lease} /></p>}
      <dl className="tn-facts">
        <div><dt>Last TravelNet wake</dt><dd>{state.woken_at ? <Time value={state.woken_at} /> : '—'}</dd></div>
        <div><dt>Power guard</dt><dd>{state.guard}</dd></div>
        <div><dt>Checked</dt><dd>{updatedAt && <Time value={updatedAt} precision="second" dateless />}</dd></div>
      </dl>
      {progress && (
        <div role="status" aria-live="polite">
          <Bar label={progress.text} value="" share={progress.pct / 100} tone={progress.timedOut ? 'orange' : progress.done ? 'green' : 'blue'} />
        </div>
      )}
      {failed && <p className="tn-note tn-tone-orange">The latest check failed; this is the last answer.</p>}
      {state.error && <p className="tn-note tn-tone-orange">TravelNet: {state.error}</p>}

      <div className="tn-actions">
        <Button disabled={busy || !state.can_wake || moving} onClick={() => act('Wake', '/api/compute/wake', { method: 'POST' }, 'wake')}>Wake</Button>
        <Button kind="danger" disabled={busy || !state.can_shutdown || moving}
          onClick={() => { if (window.confirm('Shut the compute PC down now?')) act('Shut down', '/api/compute/shutdown', { method: 'POST' }, shutdownKind) }}>Shut down</Button>
      </div>
      <div className="tn-toolbar">
        <Field label="Keep on for (hours)" type="number" inputMode="numeric" min="1" max={state.max_lease_hours} value={hours} onChange={(e) => setHours(e.target.value)} />
        <Field label="Reason (optional)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button kind="tinted" disabled={busy || !validLeaseHours(hours, state.max_lease_hours)}
          onClick={() => act('Keep on', '/api/compute/lease', { method: 'POST', body: JSON.stringify({ hours: Number(hours), reason }) })}>Keep on</Button>
        {state.has_lease && <Button kind="tinted" disabled={busy} onClick={() => act('End lease', '/api/compute/lease', { method: 'DELETE' })}>End lease</Button>}
      </div>
      <p className="tn-foot">{state.hint}</p>
      {message && <p className={`tn-note tn-tone-${message.tone}`} role="status">{message.text}</p>}
    </Card>
  )
}
