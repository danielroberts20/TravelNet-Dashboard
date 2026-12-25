import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../../api'
import { PHASES, SHOWN, bar, runDates, runTitle, where } from '../../../phasesCard'
import { dayLabel } from '../../../time'
import { Card } from '../../Card'

const dim = { color: 'var(--text-dim)', fontSize: 12 }
const heading = { ...dim, fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '18px 0 8px' }
const colour = (phase) => PHASES[phase]?.colour || 'var(--border)'
const describe = (r) => `${runTitle(r)}, ${runDates(r, dayLabel(r.first), dayLabel(r.last))}`

function Run({ run }) {
  return (
    <div style={{ display: 'flex', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
      <span aria-hidden style={{ color: colour(run.phase) }}>●</span>
      <div>
        <div style={{ color: 'var(--text-hi)' }}>
          {runTitle(run)}{run.confirmed && <span className="badge badge-dim" style={{ marginLeft: 8 }}>confirmed</span>}
        </div>
        <div style={dim}>
          {runDates(run, dayLabel(run.first), dayLabel(run.last))}
          {run.name && ` · ${where(run)}`}
          {run.phase === 'settled' && run.place && ` · based at ${run.place}`}
          {run.away_nights > 0 && ` · ${run.away_nights} night${run.away_nights === 1 ? '' : 's'} away`}
        </div>
      </div>
    </div>
  )
}

/** Trip phases: where the trip was settled, moving or in transit. */
export default function PhasesCard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [all, setAll] = useState(false)

  useEffect(() => {
    apiJson('/api/location/ml/phases')
      .then((d) => { if (d.error) throw new Error(d.error); setData(d) })
      .catch((e) => setError(e.message))
  }, [])

  const runs = data?.runs || []
  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>Trip phases</div>
        <span style={dim}>A rule: settled means the same base 9 of the last 14 nights.</span>
      </div>
      {error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Could not load: {error}</div>}
      {!error && !data && <div style={{ ...dim, marginTop: 10 }}>Loading…</div>}
      {data && runs.length === 0 && <div style={{ ...dim, marginTop: 10 }}>No phases marked yet.</div>}
      {runs.length > 0 && (
        <>
          <div style={{ display: 'flex', height: 14, borderRadius: 4, overflow: 'hidden', marginTop: 12 }}>
            {bar(runs).map((b) => (
              <div key={b.key} title={describe(b.run)} style={{ width: `${b.share * 100}%`, background: colour(b.phase) }} />
            ))}
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
            {Object.entries(PHASES).map(([key, p]) => (
              <span key={key} style={dim}><span aria-hidden style={{ color: p.colour }}>● </span>{p.label}</span>
            ))}
          </div>
          <div style={heading}>Timeline</div>
          {(all ? runs : runs.slice(0, SHOWN)).map((r) => <Run key={r.first} run={r} />)}
          {runs.length > SHOWN && (
            <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${runs.length}`}
            </button>
          )}
          <div style={{ ...dim, marginTop: 8 }}>Confirm or name a settled stretch in <Link to="/location/review">Review</Link>.</div>
        </>
      )}
      {data?.baselines.length > 0 && (
        <>
          <div style={heading}>Baselines by phase</div>
          {data.baselines.map((b) => (
            <div key={`${b.country_code}|${b.phase}`} style={dim}>
              {where(b)}, {PHASES[b.phase]?.label.toLowerCase() || b.phase}: {b.days} day{b.days === 1 ? '' : 's'}
              {b.days < 21 && ' (blended with the country until 21)'}
            </div>
          ))}
        </>
      )}
    </Card>
  )
}
