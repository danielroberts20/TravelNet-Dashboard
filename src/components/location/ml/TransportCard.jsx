import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../../api'
import { dayLabel } from '../../../time'
import { Card } from '../../Card'

const MODES = {
  walk: 'Walk', run: 'Run', cycle: 'Cycle', car: 'Car or taxi', bus: 'Bus', train: 'Train, tram or tube',
  boat: 'Boat or ferry', road: 'Other vehicle', flight: 'Flight',
}
const dim = { color: 'var(--text-dim)', fontSize: 12 }
const cell = { padding: '4px 0', borderBottom: '1px solid var(--border)', textAlign: 'right' }
const name = (key) => MODES[key] || key
const share = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`)

/** Transport mode: how many journeys have been answered, and how well each type is told apart. */
export default function TransportCard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    apiJson('/api/location/ml/transport')
      .then((d) => { if (d.error) throw new Error(d.error); setData(d) })
      .catch((e) => setError(e.message))
  }, [])

  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>How you travel</div>
        {data?.status?.mode === 'shadow' && <span className="badge badge-dim">shadow</span>}
        <span style={dim}>{data?.status?.reason}</span>
      </div>
      {error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Could not load: {error}</div>}
      {!error && !data && <div style={{ ...dim, marginTop: 10 }}>Loading…</div>}
      {data && (
        <>
          <div style={{ ...dim, marginTop: 8 }}>
            {data.answers.length
              ? `Your answers so far: ${data.answers.map((a) => `${name(a.mode)} ${a.n}`).join(', ')}.`
              : 'No journeys answered yet.'} Answer more in <Link to="/location/review">Review</Link>.
          </div>
          {data.scores && (
            <>
              <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12, fontSize: 13 }}>
                <thead>
                  <tr style={dim}>
                    <th style={{ ...cell, textAlign: 'left' }}>Type</th>
                    <th style={cell}>Journeys scored</th>
                    <th style={cell}>Model</th>
                    <th style={cell}>Speed rules</th>
                  </tr>
                </thead>
                <tbody>
                  {data.scores.types.map((t) => (
                    <tr key={t.mode}>
                      <td style={{ ...cell, textAlign: 'left', color: 'var(--text-hi)' }}>{name(t.mode)}</td>
                      <td style={cell}>{t.n}</td>
                      <td style={cell}>{share(t.model)}</td>
                      <td style={cell}>{share(t.simple)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td style={{ ...cell, textAlign: 'left' }}>All types, equal weight</td>
                    <td style={cell} />
                    <td style={cell}>{share(data.scores.model)}</td>
                    <td style={cell}>{share(data.scores.simple)}</td>
                  </tr>
                </tbody>
              </table>
              <div style={{ ...dim, marginTop: 8 }}>
                Trained {dayLabel(data.scores.trained_on)} and scored on your answers, each week using only earlier ones.
                Higher is better. {data.scores.serving ? '' : 'It did not beat the speed rules, so they still decide.'}
              </div>
            </>
          )}
        </>
      )}
    </Card>
  )
}
