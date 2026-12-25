import { useState } from 'react'
import { Card } from '../../components/Card'
import { usePolling } from '../../hooks/usePolling'
import { hoursLabel } from '../../hubStatus'
import { dayLabel } from '../../time'

const RANGES = [14, 30, 60]
const SLEEP = [['deep_h', 'Deep', 'var(--accent)'], ['rem_h', 'REM', 'var(--blue, #3d8ef0)'], ['core_h', 'Core', 'var(--text-dim)']]

/** Bars for one value per day. `stack` is [[key, colour]] to stack several values in one bar. Missing days stay empty. */
function Bars({ days, value, stack, format = (v) => v }) {
  const total = (d) => (stack ? stack.reduce((a, [k]) => a + (d[k] || 0), 0) : d[value] || 0)
  const max = Math.max(...days.map(total), 1)
  const w = 10
  const H = 80
  return (
    <svg viewBox={`0 0 ${days.length * w} ${H}`} preserveAspectRatio="none" role="img" style={{ width: '100%', height: 110 }}>
      {days.map((d, i) => {
        let y = H
        const parts = stack || [[value, 'var(--accent)']]
        return (
          <g key={d.day}>
            <title>{`${dayLabel(d.day)}: ${format(total(d))}`}</title>
            {parts.map(([k, colour]) => {
              const h = ((d[k] || 0) / max) * (H - 4)
              y -= h
              return h > 0 ? <rect key={k} x={i * w + 1} y={y} width={w - 2} height={h} fill={colour} /> : null
            })}
          </g>
        )
      })}
    </svg>
  )
}

/** A line through the days that have a value. */
function Lines({ days, series }) {
  const vals = series.flatMap(([k]) => days.map((d) => d[k]).filter((v) => v != null))
  if (!vals.length) return <span className="dim">No readings in this period.</span>
  const lo = Math.min(...vals) - 2
  const hi = Math.max(...vals) + 2
  const w = 10
  const H = 80
  const y = (v) => H - 4 - ((v - lo) / (hi - lo)) * (H - 8)
  return (
    <svg viewBox={`0 0 ${days.length * w} ${H}`} preserveAspectRatio="none" role="img" style={{ width: '100%', height: 110 }}>
      {series.map(([k, colour]) => (
        <polyline key={k} fill="none" stroke={colour} strokeWidth="1.5" vectorEffect="non-scaling-stroke"
                  points={days.map((d, i) => (d[k] != null ? `${i * w + w / 2},${y(d[k]).toFixed(1)}` : null)).filter(Boolean).join(' ')} />
      ))}
    </svg>
  )
}

/** Sleep, steps, exercise and heart rate, one point per day. */
export default function TrendsTab() {
  const [days, setDays] = useState(14)
  const { data, error, loading } = usePolling(`/api/health/trends?days=${days}`, 300000)
  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load trends: {error}</span></Card>
  if (loading || !data) return <div className="dim">Loading…</div>
  const d = data.days
  const range = d.length ? `${dayLabel(d[0].day)} to ${dayLabel(d[d.length - 1].day)}` : ''
  const slept = d.filter((x) => x.sleep_h)
  const avgSleep = slept.length ? slept.reduce((a, x) => a + x.sleep_h, 0) / slept.length : null

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        {RANGES.map((r) => (
          <button key={r} className={`btn btn-sm ${days === r ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setDays(r)}>{r} days</button>
        ))}
        <span className="dim" style={{ fontSize: 12 }}>{range} · days follow your time zone ({data.timezone})</span>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 18 }}>
        <Card title={`Sleep per night${avgSleep ? ` · average ${hoursLabel(avgSleep)}` : ''}`}>
          <Bars days={d} stack={SLEEP.map(([k, , c]) => [k, c])} format={hoursLabel} />
          <div className="dim" style={{ fontSize: 11 }}>
            {SLEEP.map(([k, name, c]) => <span key={k} style={{ marginRight: 12 }}><span style={{ color: c }}>■</span> {name}</span>)}
            time awake is not counted
          </div>
        </Card>
        <Card title="Steps per day">
          <Bars days={d} value="steps" format={(v) => Math.round(v).toLocaleString()} />
        </Card>
        <Card title="Exercise minutes per day">
          <Bars days={d} value="exercise_min" format={(v) => `${Math.round(v)} min`} />
        </Card>
        <Card title="Heart rate per day">
          <Lines days={d} series={[['avg_hr', 'var(--accent)'], ['resting_hr', 'var(--green)']]} />
          <div className="dim" style={{ fontSize: 11 }}>
            <span style={{ color: 'var(--accent)' }}>■</span> Average &nbsp;<span style={{ color: 'var(--green)' }}>■</span> Resting
          </div>
        </Card>
      </div>
    </div>
  )
}
