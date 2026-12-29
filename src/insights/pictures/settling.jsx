// Settling in and jet lag (L13): each measure by day since a move, and how long it takes to be back to usual.
import { MEASURES, daysBack, extent, fitted, linePath, median, valueText } from '../../settlingCard'
import { dayLabel } from '../../time'
import { Fold } from '../../ui'

const WIDTH = 600, HEIGHT = 90, DAYS = 60

function Chart({ measure, moves, latest }) {
  const range = extent(moves)
  const now = moves.find((m) => m.date === latest)
  const days = daysBack(now?.tau_days)
  const step = WIDTH / (DAYS - 1)
  const path = (points) => linePath(points, DAYS, range, WIDTH, HEIGHT)
  return (
    <>
      <h3 className="tn-sub">{measure.name}</h3>
      {days && <p className="tn-foot">90% back to usual in about {days} days ({daysBack(now.tau_low)} to {daysBack(now.tau_high)})</p>}
      <div className="tn-ends"><span>{valueText(measure, range[1])}</span></div>
      <svg className="tn-chart" viewBox={`-2 -2 ${WIDTH + 4} ${HEIGHT + 4}`} preserveAspectRatio="none" role="img"
        aria-label={`${measure.name} by day since arriving`} style={{ height: HEIGHT }}>
        {[...moves].reverse().map((m) => (
          <path key={m.date} d={path(m.points)} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={m.date === latest ? 2 : 1}
            stroke={m.date === latest ? 'var(--tn-blue)' : 'var(--tn-gray)'} strokeOpacity={m.date === latest ? 1 : 0.6} />
        ))}
        {now?.usual != null && <path d={path(Array(DAYS).fill(now.usual))} stroke="var(--tn-text)" strokeOpacity={0.4} vectorEffect="non-scaling-stroke" />}
        {now?.tau_days != null && <path d={path(fitted(now, DAYS))} fill="none" stroke="var(--tn-text)" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
        {Array.from({ length: DAYS }, (_, d) => (
          <rect key={d} x={d * step - step / 2} y={0} width={step} height={HEIGHT} fill="transparent">
            <title>{[`Day ${d}`, ...moves.filter((m) => m.points[d] != null).map((m) => `${dayLabel(m.date)}: ${valueText(measure, m.points[d])}`)].join('\n')}</title>
          </rect>
        ))}
      </svg>
      <div className="tn-ends"><span>{valueText(measure, range[0])}</span><span>day {DAYS - 1}</span></div>
    </>
  )
}

export default function Settling({ data }) {
  const latest = data.moves[0]
  if (!latest) return null
  const measures = MEASURES.map((m) => ({ ...m, moves: data.measures.find((x) => x.measure === m.key)?.moves || [] }))
    .filter((m) => m.moves.some((move) => move.points.some((v) => v != null)))
  // Those with a number come first, quickest to recover at the top.
  const tau = (m) => m.moves.find((x) => x.date === latest.date)?.tau_days ?? Infinity
  measures.sort((a, b) => tau(a) - tau(b) || 0)
  const chart = (m) => <Chart key={m.key} measure={m} moves={m.moves} latest={latest.date} />
  if (!measures.length) return null
  return (
    <>
      <p className="tn-foot">
        Blue: since arriving {dayLabel(latest.date)}
        {latest.day != null && `, ${latest.day} days ago`}
        {latest.shift_hours !== 0 && ` (${Math.abs(latest.shift_hours)} h ${latest.shift_hours > 0 ? 'ahead of' : 'behind'} where you came from)`}.
        {data.moves.length > 1 && ` Grey: ${data.moves.slice(1).map((m) => dayLabel(m.date)).join(', ')}.`} The flat line is the usual level.
      </p>
      {chart(measures[0])}
      <Fold label={measures.length > 1 ? 'The other measures and a table' : 'As a table'}>
        {measures.slice(1).map(chart)}
        <h3 className="tn-sub">As a table</h3>
        <div className="tn-table-wrap">
          <table className="tn-table">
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
        </div>
      </Fold>
    </>
  )
}
