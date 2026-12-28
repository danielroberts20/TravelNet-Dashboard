import { useEffect, useState } from 'react'
import { apiJson } from '../../../api'
import { MODE_BADGE } from '../../../mlModels'
import { MEASURES, daysBack, extent, fitted, linePath, median, valueText } from '../../../settlingCard'
import { dayLabel } from '../../../time'
import { Card } from '../../Card'

const dim = { color: 'var(--text-dim)', fontSize: 12 }
const heading = { ...dim, fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '18px 0 6px' }
const WIDTH = 600, HEIGHT = 90, DAYS = 60

function Chart({ measure, moves, latest }) {
  const range = extent(moves)
  const now = moves.find((m) => m.date === latest)
  const days = daysBack(now?.tau_days)
  const step = WIDTH / (DAYS - 1)
  const path = (points) => linePath(points, DAYS, range, WIDTH, HEIGHT)
  return (
    <>
      <div style={heading}>{measure.name}</div>
      <div style={{ ...dim, display: 'flex', justifyContent: 'space-between' }}>
        <span>{valueText(measure, range[1])}</span>
        {days && <span>90% back to usual in about {days} days ({daysBack(now.tau_low)} to {daysBack(now.tau_high)})</span>}
      </div>
      <svg viewBox={`-2 -2 ${WIDTH + 4} ${HEIGHT + 4}`} preserveAspectRatio="none" role="img" aria-label={`${measure.name} by day since arriving`}
           style={{ width: '100%', height: HEIGHT, display: 'block', borderBottom: '1px solid var(--border2)' }}>
        {[...moves].reverse().map((m) => (
          <path key={m.date} d={path(m.points)} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={m.date === latest ? 2 : 1}
                stroke={m.date === latest ? 'var(--accent)' : 'var(--text-dim)'} strokeOpacity={m.date === latest ? 1 : 0.55} />
        ))}
        {now?.usual != null && <path d={path(Array(DAYS).fill(now.usual))} stroke="var(--text-hi)" strokeOpacity={0.4} vectorEffect="non-scaling-stroke" />}
        {now?.tau_days != null && <path d={path(fitted(now, DAYS))} fill="none" stroke="var(--text-hi)" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
        {Array.from({ length: DAYS }, (_, d) => (
          <rect key={d} x={d * step - step / 2} y={0} width={step} height={HEIGHT} fill="transparent">
            <title>{[`Day ${d}`, ...moves.filter((m) => m.points[d] != null).map((m) => `${dayLabel(m.date)}: ${valueText(measure, m.points[d])}`)].join('\n')}</title>
          </rect>
        ))}
      </svg>
      <div style={{ ...dim, display: 'flex', justifyContent: 'space-between' }}>
        <span>{valueText(measure, range[0])}</span><span>day {DAYS - 1}</span>
      </div>
    </>
  )
}

/** The settling model: each measure by day since a move, and how long it takes to be back to usual. */
export default function SettlingCard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    apiJson('/api/location/ml/settling')
      .then((d) => { if (d.error) throw new Error(d.error); setData(d) })
      .catch((e) => setError(e.message))
  }, [])

  const status = data?.status
  const latest = data?.moves[0]
  const measures = MEASURES.map((m) => ({ ...m, moves: data?.measures.find((x) => x.measure === m.key)?.moves || [] }))
    .filter((m) => m.moves.some((move) => move.points.some((v) => v != null)))
  // Those with a number come first, quickest to recover at the top.
  const tau = (m) => m.moves.find((x) => x.date === latest?.date)?.tau_days ?? Infinity
  measures.sort((a, b) => tau(a) - tau(b) || 0)

  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>Settling in and jet lag</div>
        {status && <span className={`badge ${MODE_BADGE[status.mode] || 'badge-dim'}`}>{status.mode}</span>}
      </div>
      {error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Could not load: {error}</div>}
      {!error && !data && <div style={{ ...dim, marginTop: 10 }}>Loading…</div>}
      {status?.last_error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Last run failed: {status.last_error}</div>}
      {data && <div style={{ ...dim, marginTop: 8 }}>{status?.reason || 'This model has not run yet.'}</div>}
      {latest && (
        <>
          <div style={{ ...dim, marginTop: 8 }}>
            Blue: since arriving {dayLabel(latest.date)}
            {latest.day != null && `, ${latest.day} days ago`}
            {latest.shift_hours !== 0 && ` (${Math.abs(latest.shift_hours)} h ${latest.shift_hours > 0 ? 'ahead of' : 'behind'} where you came from)`}.
            {data.moves.length > 1 && ` Grey: ${data.moves.slice(1).map((m) => dayLabel(m.date)).join(', ')}.`} The flat line is the usual level.
          </div>
          {measures.map((m) => <Chart key={m.key} measure={m} moves={m.moves} latest={latest.date} />)}
          <details style={{ marginTop: 16 }}>
            <summary style={{ ...dim, cursor: 'pointer' }}>As a table</summary>
            <table style={{ width: '100%', fontSize: 12, marginTop: 8, textAlign: 'left' }}>
              <thead><tr><th>Measure</th><th>Arrived</th><th>First week</th><th>After 3 weeks</th></tr></thead>
              <tbody>
                {measures.flatMap((m) => m.moves.map((move) => (
                  <tr key={`${m.key}${move.date}`}>
                    <td>{m.name}</td><td>{dayLabel(move.date)}</td>
                    <td>{valueText(m, median(move.points.slice(0, 7)))}</td>
                    <td>{valueText(m, median(move.points.slice(21)))}</td>
                  </tr>
                )))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </Card>
  )
}
