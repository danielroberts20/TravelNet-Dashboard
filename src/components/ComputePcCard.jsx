import { useCallback, useEffect, useState } from 'react'
import { Card } from './Card'
import { apiFetch, apiJson } from '../api'
import { describeComputePc, validLeaseHours } from '../computePc'

// The GPU PC's power state and controls. TravelNet owns the policy (24 h after a wake, leases, the power guard on the
// PC); this card shows it and relays Wake / Keep on / End lease / Shut down.
export default function ComputePcCard() {
  const [state, setState] = useState(null)
  const [hours, setHours] = useState('4')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  const load = useCallback(() => {
    apiJson('/api/compute/state').then(setState).catch(() => setState({ error: 'Unavailable' }))
  }, [])
  useEffect(() => { load() }, [load])

  const d = describeComputePc(state)
  if (d.status === 'loading') return null

  const act = async (label, url, options) => {
    setBusy(true); setMessage(null)
    try {
      const resp = await apiFetch(url, { headers: { 'Content-Type': 'application/json' }, ...options })
      const body = await resp.json().catch(() => ({}))
      setMessage(resp.ok ? { tone: 'ok', text: `${label}: done` } : { tone: 'err', text: `${label}: ${body.error || body.detail || 'HTTP ' + resp.status}` })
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
            <div style={{ fontFamily: 'var(--mono)', fontSize: '20px', color: statusColor }}>{d.statusText}</div></div>
          <div><div className="stat-label">Last TravelNet wake</div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--text-hi)', marginTop: '6px' }}>{d.woken}</div></div>
          <div><div className="stat-label">Power guard</div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--text-hi)', marginTop: '6px' }}>{d.guard}</div></div>
        </div>
        {d.deadline && <div style={{ fontSize: '12px', color: toneColor[d.deadline.tone], marginBottom: '4px' }}>{d.deadline.text}</div>}
        <div style={{ fontSize: '12px', color: 'var(--text-dim)', marginBottom: '12px' }}>{d.leaseText}</div>
        {d.error && <div style={{ fontSize: '12px', color: 'var(--yellow)', marginBottom: '8px' }}>TravelNet: {d.error}</div>}

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !d.canWake}
            onClick={() => act('Wake', '/api/compute/wake', { method: 'POST' })}>Wake</button>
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
          <button type="button" className="btn btn-danger btn-sm" disabled={busy || !d.canShutdown}
            onClick={() => { if (window.confirm('Shut the compute PC down now?')) act('Shut down', '/api/compute/shutdown', { method: 'POST' }) }}>Shut down</button>
        </div>
        {message && <div style={{ fontSize: '12px', marginTop: '8px', color: message.tone === 'ok' ? 'var(--green)' : 'var(--red)' }}>{message.text}</div>}
      </Card>
    </>
  )
}
