import { useEffect, useState } from 'react'
import { apiJson } from '../api'
import { MODE_BADGE, modelRows, scoreLabel } from '../mlModels'
import { Time } from './Time'

const dim = { color: 'var(--text-dim)', fontSize: '12px' }

/** The ML page's table of location models: mode, data gate, score against the simple method and last run. */
export default function LocationModels() {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    apiJson('/api/ml/models')
      .then((d) => { if (d.error) throw new Error(d.error); setStatus(d.models) })
      .catch((e) => setError(e.message))
  }, [])

  return (
    <>
      <div style={{ marginBottom: '8px' }}>
        <span className="card-title">Location models</span>
      </div>
      <div className="card" style={{ marginBottom: '24px' }}>
        {error && <div style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--red)' }}>{error}</div>}
        {!error && !status && <div style={dim}>Loading…</div>}
        {status && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Model</th><th>Mode</th><th>Data gate</th><th>Score</th><th>Last run</th></tr>
              </thead>
              <tbody>
                {modelRows(status).map((m) => (
                  <tr key={m.model}>
                    <td style={{ color: m.built ? 'var(--text-hi)' : 'var(--text-dim)' }}>{m.name}</td>
                    <td>
                      <span className={`badge ${MODE_BADGE[m.mode] || 'badge-dim'}`}>{m.built ? m.mode : 'Not built'}</span>
                    </td>
                    <td style={{ ...dim, whiteSpace: 'normal', minWidth: 200 }}>
                      {m.reason || '—'}
                      {m.last_error && <div style={{ color: 'var(--red)' }}>Last run failed: {m.last_error}</div>}
                    </td>
                    <td style={dim}>{scoreLabel(m)}</td>
                    <td style={dim}>{m.last_run_at ? <Time value={m.last_run_at} /> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
