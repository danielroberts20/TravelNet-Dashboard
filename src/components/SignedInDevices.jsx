import { useCallback, useEffect, useState } from 'react'
import { apiFetch } from '../api'
import { useTime } from '../contexts/TimeContext'
import { Badge } from './Badge'

const accessText = a => a === 'ok' ? 'passed' : a ? `failed (${a})` : 'not checked'

// Every device with a live login, newest use first, each with its own sign-out.
export function SignedInDevices() {
  const { fmt } = useTime()
  const [data, setData]   = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy]   = useState(false)

  const load = useCallback(async () => {
    const r = await apiFetch('/api/devices')
    const d = await r.json()
    if (!r.ok) throw new Error(d.error || r.statusText)
    setData(d)
  }, [])

  useEffect(() => { load().catch(e => setError(e.message)) }, [load])

  async function signOut(path) {
    setBusy(true)
    setError('')
    try {
      const r = await apiFetch(path, { method: 'POST' })
      if (!r.ok) throw new Error((await r.json()).error || r.statusText)
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const devices = data?.devices ?? []
  return (
    <section className="card" style={{ marginBottom: '20px' }} aria-label="Signed-in devices">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <strong style={{ color: 'var(--text-hi)' }}>Signed-in devices</strong>
          {data && <div style={{ fontSize: '12px', color: 'var(--text-dim)', marginTop: '2px' }}>
            A login lasts {data.session_days} days. Cloudflare check: {
              data.access_check === 'enforce' ? 'on' : data.access_check === 'report' ? 'noting failures only' : 'off'}.
          </div>}
        </div>
        {devices.some(d => !d.current) && (
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => signOut('/api/devices/sign-out-others')}>
            Sign out all others
          </button>
        )}
      </div>
      {error && <p role="alert" style={{ color: 'var(--red)', fontSize: '12px' }}>{error}</p>}
      {!data && !error && <p style={{ color: 'var(--text-dim)', fontSize: '12px' }}>Loading devices…</p>}
      {devices.map(d => (
        <div key={d.id} style={{ display: 'flex', gap: '12px', alignItems: 'center', justifyContent: 'space-between',
                                 borderTop: '1px solid var(--border)', padding: '10px 0', marginTop: '10px' }}>
          <div style={{ minWidth: 0 }}>
            <div>{d.device} {d.current && <Badge variant="green">this device</Badge>}</div>
            <div style={{ fontSize: '12px', color: 'var(--text-dim)' }}>
              Last used {fmt(d.last_used)} · signed in {fmt(d.signed_in)} · ends {fmt(d.expires)}
              {data.access_check !== 'off' && <> · Cloudflare {accessText(d.access)}</>}
            </div>
          </div>
          {!d.current && (
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => signOut(`/api/devices/${d.id}/sign-out`)}>
              Sign out
            </button>
          )}
        </div>
      ))}
    </section>
  )
}
