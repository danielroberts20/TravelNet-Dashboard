import { useEffect, useMemo, useState } from 'react'
import { apiJson } from '../../api'
import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { Time } from '../../components/Time'
import { usePolling } from '../../hooks/usePolling'

const FILTERS = [
  ['attention', 'Needs attention', (g) => g.status === 'open' || g.status === 'confirmed'],
  ['resolved', 'Resolved', (g) => g.status === 'resolved'],
  ['lost', 'Unrecoverable', (g) => g.status === 'unrecoverable'],
  ['all', 'All', () => true],
]
const STATUS_BADGE = { open: 'yellow', confirmed: 'red', resolved: 'green', unrecoverable: 'dim' }

const post = (path, body) => apiJson(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
})

/** Holes in the health data, with the actions TravelNet offers: check off a manual export, mark one lost, recover from the phone. */
export default function GapsTab({ onChange, showToast }) {
  const { data, error, loading, reload } = usePolling('/api/health/gaps', 60000)
  const [filter, setFilter] = useState('attention')
  const [busy, setBusy] = useState(null)
  const [recoverId, setRecoverId] = useState(undefined)   // deployment id, null if there is none

  useEffect(() => {
    apiJson('/api/prefect/deployments')
      .then((deps) => setRecoverId(Array.isArray(deps) ? (deps.find((d) => String(d.name || '').toLowerCase().replace(/[^a-z]/g, '') === 'recoverhealthgaps')?.id ?? null) : null))
      .catch(() => setRecoverId(null))
  }, [])

  const rows = useMemo(() => {
    const test = FILTERS.find(([k]) => k === filter)[2]
    return (Array.isArray(data) ? data : []).filter(test).sort((a, b) => String(b.window_start).localeCompare(String(a.window_start)))
  }, [data, filter])

  const act = async (g, action) => {
    setBusy(g.id)
    try {
      const r = await post(`/api/health/gaps/${g.id}/${action}`)
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      await reload()
      onChange && onChange()
    } catch (e) {
      showToast(`Not saved: ${e.message}`, 'var(--red)')
    } finally {
      setBusy(null)
    }
  }

  const recover = async () => {
    setBusy('recover')
    try {
      const r = await post(`/api/prefect/run/${recoverId}`)
      if (r.error) throw new Error(r.error)
      showToast('Recovery started: follow it on the Schedule page', 'var(--green)')
    } catch (e) {
      showToast(`Could not start recovery: ${e.message}`, 'var(--red)')
    } finally {
      setBusy(null)
    }
  }

  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load gaps: {error}</span></Card>
  if (loading) return <div className="dim">Loading…</div>

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
        {FILTERS.map(([k, label]) => (
          <button key={k} className={`btn btn-sm ${filter === k ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setFilter(k)}>{label}</button>
        ))}
        <span style={{ flex: 1 }} />
        <button className="btn btn-ghost btn-sm" disabled={!recoverId || busy === 'recover'} onClick={recover}
                title={recoverId ? 'Pull confirmed gaps from the phone' : 'The recovery deployment was not found'}>
          📲 Recover from phone
        </button>
      </div>
      <div className="dim" style={{ fontSize: 12, marginBottom: 12 }}>
        A gap is a stretch where a metric stopped arriving. Run a manual Health Auto Export for the range shown, then
        choose <b>Mark exported</b>: the next daily check looks again and marks it resolved, or unrecoverable if the data is
        genuinely not there.
      </div>
      <Card>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Window</th><th>Metrics</th><th>Status</th><th>Export range</th><th /></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={5} className="dim">Nothing here.</td></tr>}
              {rows.map((g) => (
                <tr key={g.id} style={{ opacity: busy === g.id ? 0.6 : 1 }}>
                  <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                    <Time value={g.window_start} />
                    <div className="dim" style={{ fontSize: 11 }}>{g.window_end ? <>to <Time value={g.window_end} /></> : 'still going'}</div>
                  </td>
                  <td style={{ maxWidth: 280, wordBreak: 'break-word' }}>{g.metrics.join(', ')}</td>
                  <td>
                    <Badge variant={STATUS_BADGE[g.status] || 'dim'}>{g.status}</Badge>
                    {g.critical ? <Badge variant="red">critical</Badge> : null}
                    {g.pull_attempts > 0 && <div className="dim" style={{ fontSize: 11 }}>{g.pull_attempts} phone pull{g.pull_attempts === 1 ? '' : 's'}</div>}
                    {g.exported_at && <div className="dim" style={{ fontSize: 11 }}>exported</div>}
                  </td>
                  <td className="mono dim" style={{ fontSize: 11 }}>
                    {g.export_range ? <><Time value={g.export_range[0]} /><br />to <Time value={g.export_range[1]} /></> : '—'}
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {(g.status === 'open' || g.status === 'confirmed') && (
                      <>
                        <button className="btn btn-ghost btn-sm" disabled={busy === g.id || !!g.exported_at} onClick={() => act(g, 'exported')}>Mark exported</button>{' '}
                        <button className="btn btn-ghost btn-sm" disabled={busy === g.id} onClick={() => act(g, 'dismiss')}
                                title="The data is genuinely not there">Can't recover</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
