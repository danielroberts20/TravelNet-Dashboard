import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../../api'
import { dayLabel } from '../../../time'
import { Card } from '../../Card'

const dim = { color: 'var(--text-dim)', fontSize: 12 }
const heading = { ...dim, fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '18px 0 8px' }
const cell = { padding: '4px 0', borderBottom: '1px solid var(--border)', textAlign: 'right' }
const COLOURS = ['var(--green)', 'var(--amber)', 'var(--blue)', 'var(--red)', 'var(--text-hi)', 'var(--text-dim)']
const percent = (v) => (v == null || Number.isNaN(v) ? '—' : `${Math.round(v * 100)}%`)
const days = (v) => (v == null || Number.isNaN(v) ? '—' : `${v.toFixed(1)} days`)
const span = (r) => (r.first === r.last ? dayLabel(r.first) : `${dayLabel(r.first)} to ${dayLabel(r.last)}`)

function Bar({ label, runs, colour, title }) {
  const total = runs.reduce((n, r) => n + r.days, 0)
  return (
    <>
      <div style={{ ...dim, margin: '10px 0 4px' }}>{label}</div>
      <div style={{ display: 'flex', height: 14, borderRadius: 4, overflow: 'hidden' }}>
        {runs.map((r) => (
          <div key={r.first} title={`${title(r.state)}, ${span(r)}`}
            style={{ width: `${(r.days / total) * 100}%`, background: colour(r.state) }} />
        ))}
      </div>
    </>
  )
}

/** The learned trip phase model: the types of day it found, and how it compares with the rule. */
export default function LearnedPhasesCard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    apiJson('/api/location/ml/learned_phases')
      .then((d) => { if (d.error) throw new Error(d.error); setData(d) })
      .catch((e) => setError(e.message))
  }, [])

  const states = data?.states || []
  const index = Object.fromEntries(states.map((s, i) => [s.state, i]))
  const colour = (id) => COLOURS[(index[id] ?? COLOURS.length - 1) % COLOURS.length]
  const title = (id) => states[index[id]]?.name || 'Unnamed'
  const scores = data?.scores

  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>Types of day, learned</div>
        {data?.status?.mode === 'shadow' && <span className="badge badge-dim">shadow</span>}
        <span style={dim}>{data?.status?.reason}</span>
      </div>
      {error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Could not load: {error}</div>}
      {!error && !data && <div style={{ ...dim, marginTop: 10 }}>Loading…</div>}
      {data && states.length === 0 && <div style={{ ...dim, marginTop: 10 }}>Not trained yet.</div>}
      {states.length > 0 && (
        <>
          <Bar label="Looking back, using every day" runs={data.full} colour={colour} title={title} />
          <Bar label="As it read at the time, using only the days before" runs={data.past} colour={colour} title={title} />
          <div style={heading}>Types</div>
          {states.map((s) => (
            <div key={s.state} style={{ display: 'flex', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
              <span aria-hidden style={{ color: colour(s.state) }}>●</span>
              <div>
                <div style={{ color: 'var(--text-hi)' }}>
                  {s.name}{!s.named && <span className="badge badge-dim" style={{ marginLeft: 8 }}>suggested name</span>}
                </div>
                <div style={dim}>
                  {s.days} day{s.days === 1 ? '' : 's'} · counts as {s.phase}
                  {s.averages.hours_away != null && ` · ${s.averages.hours_away.toFixed(1)} hours away from base`}
                  {s.averages.base_changed != null && ` · base changes on ${percent(s.averages.base_changed)} of days`}
                </div>
              </div>
            </div>
          ))}
          <div style={{ ...dim, marginTop: 8 }}>Name them in <Link to="/location/review">Review</Link>.</div>
        </>
      )}
      {scores && (
        <>
          <div style={heading}>Against the rule, on stretches you confirmed</div>
          <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={dim}><th /><th style={cell}>Model</th><th style={cell}>Rule</th></tr>
            </thead>
            <tbody>
              {[['Days read right', 'phase_agreement', percent], ['Days to spot a change', 'delay_days', days],
                ['Stretches never spotted', 'missed', (v) => v ?? '—']].map(([label, key, show]) => (
                <tr key={key}>
                  <td style={{ ...cell, textAlign: 'left' }}>{label}</td>
                  <td style={cell}>{show(scores.model[key])}</td>
                  <td style={cell}>{show(scores.rule[key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ ...dim, marginTop: 8 }}>
            Both read each day from the days before it. Judged on {scores.model.days ?? 0} days and
            {' '}{scores.model.stretches ?? 0} stretch starts, trained {dayLabel(scores.trained_on)}.
          </div>
        </>
      )}
    </Card>
  )
}
