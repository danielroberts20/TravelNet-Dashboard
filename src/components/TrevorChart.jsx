import { useMemo, useRef, useState } from 'react'
import { prepareChart, niceTicks, formatValue, shortX, labelEvery, showLabel, barPath, arcPath } from '../trevorChart'

// One chart from Trevor's create_figure, drawn in plain SVG (no chart library: Dashboard decision D27).
// Thin marks, rounded data ends on the baseline, 2px gaps, recessive grid; a hover tooltip on every mark; a legend for
// two or more series; and a table view, so nothing depends on colour alone.

const W = 640, H = 280
const M = { top: 14, right: 16, bottom: 44, left: 56 }
const PW = W - M.left - M.right, PH = H - M.top - M.bottom

function Tooltip({ tip }) {
  if (!tip) return null
  return (
    <div className="tchart-tip" style={{ left: `${tip.left}%`, top: `${tip.top}%` }} role="status">
      <div className="tchart-tip-title">{tip.title}</div>
      {tip.rows.map((r, i) => (
        <div key={i} className="tchart-tip-row">
          {r.color && <span className="tchart-swatch" style={{ background: r.color }} />}
          <span className="tchart-tip-name">{r.name}</span>
          <span className="tchart-tip-value">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

function Legend({ items }) {
  if (items.length < 2) return null
  return (
    <div className="tchart-legend">
      {items.map(it => (
        <span key={it.name} className="tchart-legend-item">
          <span className="tchart-swatch" style={{ background: it.color }} />{it.name}{it.extra ? <span className="dim"> {it.extra}</span> : null}
        </span>
      ))}
    </div>
  )
}

function DataTable({ chart }) {
  if (chart.type === 'pie') {
    return (
      <table className="tchart-table"><thead><tr><th>{chart.xLabel || 'Label'}</th><th className="num">{chart.yLabel || 'Value'}</th><th className="num">Share</th></tr></thead>
        <tbody>{chart.slices.map(s => <tr key={s.label}><td>{s.label}</td><td className="num">{formatValue(s.value)}</td><td className="num">{Math.round(s.share * 100)}%</td></tr>)}</tbody></table>
    )
  }
  if (chart.type === 'scatter') {
    return (
      <table className="tchart-table"><thead><tr>{chart.series.length > 1 && <th>Series</th>}<th>{chart.xLabel || 'x'}</th><th className="num">{chart.yLabel || 'y'}</th></tr></thead>
        <tbody>{chart.series.flatMap(s => s.pts.map((p, i) => (
          <tr key={`${s.name}-${i}`}>{chart.series.length > 1 && <td>{s.name}</td>}<td>{shortX(p.x, chart.xKind)}</td><td className="num">{formatValue(p.y)}</td></tr>
        )))}</tbody></table>
    )
  }
  return (
    <table className="tchart-table">
      <thead><tr><th>{chart.xLabel || 'x'}</th>{chart.series.map(s => <th key={s.name} className="num">{s.name}</th>)}</tr></thead>
      <tbody>{chart.categories.map(x => (
        <tr key={String(x)}><td>{shortX(x, chart.xKind)}</td>{chart.series.map(s => <td key={s.name} className="num">{s.values.has(x) ? formatValue(s.values.get(x)) : '—'}</td>)}</tr>
      ))}</tbody>
    </table>
  )
}

function Axes({ ticks, y, chart, xPos, step }) {
  const every = labelEvery(chart.categories.length, Math.floor(PW / 64))
  return (
    <g className="tchart-axes">
      {ticks.map(t => (
        <g key={t}>
          <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className={t === 0 ? 'tchart-zero' : 'tchart-grid'} />
          <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end">{formatValue(t)}</text>
        </g>
      ))}
      {chart.type === 'scatter' && chart.xRange ? (() => {
        const t = niceTicks(chart.xRange[0], chart.xRange[1], 6), lo = t[0], hi = t.at(-1)
        return t.map(v => <text key={v} x={M.left + ((v - lo) / (hi - lo || 1)) * PW} y={H - M.bottom + 18} textAnchor="middle">{formatValue(v)}</text>)
      })() : chart.categories.map((x, i) => showLabel(i, chart.categories.length, every) && (
        <text key={String(x)} x={xPos(i) + (step ? step / 2 : 0)} y={H - M.bottom + 18} textAnchor="middle">{shortX(x, chart.xKind)}</text>
      ))}
      {chart.xLabel && <text x={M.left + PW / 2} y={H - 6} textAnchor="middle">{chart.xLabel}</text>}
      {chart.yLabel && <text x={M.left - 44} y={M.top + PH / 2} textAnchor="middle" transform={`rotate(-90 ${M.left - 44} ${M.top + PH / 2})`}>{chart.yLabel}</text>}
    </g>
  )
}

function Cartesian({ chart, setTip }) {
  const ticks = niceTicks(chart.yMin, chart.yMax, 5)
  const lo = ticks[0], hi = ticks.at(-1)
  const y = v => M.top + PH - ((v - lo) / (hi - lo || 1)) * PH
  const n = chart.categories.length
  const banded = chart.type === 'bar' || chart.type === 'histogram'
  const step = banded ? PW / n : 0
  const xPos = banded ? i => M.left + i * step : i => M.left + (n === 1 ? PW / 2 : (i / (n - 1)) * PW)
  const [hover, setHover] = useState(null)

  function show(i, evtX) {
    const x = chart.categories[i]
    setHover(i)
    setTip({
      left: ((banded ? xPos(i) + step / 2 : xPos(i)) / W) * 100, top: (M.top / H) * 100,
      title: shortX(x, chart.xKind),
      rows: chart.series.filter(s => s.values.has(x)).map(s => ({ name: s.name, color: chart.series.length > 1 ? s.color : null, value: formatValue(s.values.get(x)) })),
    })
  }
  function hide() { setHover(null); setTip(null) }

  const groupW = step * 0.72, gap = 2
  const barW = banded ? Math.max(2, (groupW - gap * (chart.series.length - 1)) / chart.series.length) : 0
  const base = y(Math.max(lo, Math.min(0, hi)))

  return (
    <g>
      <Axes ticks={ticks} y={y} chart={chart} xPos={xPos} step={step} />
      {banded && chart.series.map((s, si) => chart.categories.map((x, i) => s.values.has(x) && (
        <path key={`${si}-${i}`} d={barPath(xPos(i) + (step - groupW) / 2 + si * (barW + gap), base, barW, y(s.values.get(x)))}
              fill={s.color} opacity={hover == null || hover === i ? 1 : 0.45} />
      )))}
      {chart.type === 'line' && chart.series.map((s, si) => {
        const pts = chart.categories.map((x, i) => (s.values.has(x) ? `${xPos(i).toFixed(1)},${y(s.values.get(x)).toFixed(1)}` : null)).filter(Boolean)
        return <polyline key={si} points={pts.join(' ')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      })}
      {chart.type === 'line' && hover != null && (
        <g>
          <line x1={xPos(hover)} x2={xPos(hover)} y1={M.top} y2={M.top + PH} className="tchart-crosshair" />
          {chart.series.map((s, si) => s.values.has(chart.categories[hover]) && (
            <circle key={si} cx={xPos(hover)} cy={y(s.values.get(chart.categories[hover]))} r="4.5" fill={s.color} className="tchart-ring" />
          ))}
        </g>
      )}
      {chart.type === 'scatter' && <Dots chart={chart} y={y} setTip={setTip} />}
      {/* Hit targets: a full-height band per category, bigger than any mark. (A scatter's dots are their own.) */}
      {chart.type !== 'scatter' && chart.categories.map((x, i) => {
        const w = banded ? step : (n === 1 ? PW : PW / (n - 1))
        const left = banded ? xPos(i) : xPos(i) - w / 2
        return <rect key={i} x={Math.max(M.left, left)} y={M.top} width={Math.min(w, W - M.right - Math.max(M.left, left))} height={PH}
                     fill="transparent" onMouseEnter={() => show(i)} onMouseLeave={hide} onFocus={() => show(i)} onBlur={hide} tabIndex={-1} />
      })}
    </g>
  )
}

// Scatter: every point, on a numeric x scale when x is numeric (else evenly by category). Each dot has a larger
// invisible hit circle and its own tooltip.
function Dots({ chart, y, setTip }) {
  const [hover, setHover] = useState(null)
  let x
  if (chart.xRange) {
    const t = niceTicks(chart.xRange[0], chart.xRange[1], 6), lo = t[0], hi = t.at(-1)
    x = v => M.left + ((v - lo) / (hi - lo || 1)) * PW
  } else {
    const n = chart.categories.length
    x = v => M.left + (n === 1 ? PW / 2 : (chart.categories.indexOf(v) / (n - 1)) * PW)
  }
  return (
    <g>
      {chart.series.map((s, si) => s.pts.map((p, i) => {
        const key = `${si}-${i}`
        return (
          <g key={key}>
            <circle cx={x(p.x)} cy={y(p.y)} r={hover === key ? 6 : 4.5} fill={s.color} className="tchart-ring" />
            <circle cx={x(p.x)} cy={y(p.y)} r="10" fill="transparent"
                    onMouseEnter={() => { setHover(key); setTip({ left: (x(p.x) / W) * 100, top: (Math.max(M.top, y(p.y) - 60) / H) * 100,
                      title: `${chart.xLabel || 'x'}: ${shortX(p.x, chart.xKind)}`,
                      rows: [{ name: chart.series.length > 1 ? s.name : (chart.yLabel || 'y'), color: chart.series.length > 1 ? s.color : null, value: formatValue(p.y) }] }) }}
                    onMouseLeave={() => { setHover(null); setTip(null) }} />
          </g>
        )
      }))}
    </g>
  )
}

function Pie({ chart, setTip }) {
  const cx = W / 2, cy = (H - 10) / 2, r = Math.min(PH, PW) / 2 + 10, inner = r * 0.58
  const [hover, setHover] = useState(null)
  return (
    <g>
      {chart.slices.map((s, i) => {
        const mid = (s.start + s.end) / 2
        return (
          <path key={s.label} d={arcPath(cx, cy, hover === i ? r + 4 : r, inner, s.start, s.end)} fill={s.color} className="tchart-slice"
                onMouseEnter={() => { setHover(i); setTip({ left: ((cx + (r + 10) * Math.sin(mid)) / W) * 100, top: ((cy - (r + 10) * Math.cos(mid)) / H) * 100,
                  title: s.label, rows: [{ name: chart.yLabel || 'Value', value: `${formatValue(s.value)} (${Math.round(s.share * 100)}%)` }] }) }}
                onMouseLeave={() => { setHover(null); setTip(null) }} />
        )
      })}
    </g>
  )
}

export default function TrevorChart({ spec }) {
  const chart = useMemo(() => prepareChart(spec), [spec])
  const [tip, setTip] = useState(null)
  const [table, setTable] = useState(false)
  const box = useRef(null)
  if (!chart) return <div className="tchart tchart-empty">This chart has nothing to draw.</div>
  const legend = chart.type === 'pie'
    ? chart.slices.map(s => ({ name: s.label, color: s.color, extra: `${Math.round(s.share * 100)}%` }))
    : chart.series.map(s => ({ name: s.name, color: s.color }))
  return (
    <figure className="tchart" ref={box}>
      <figcaption className="tchart-head">
        <span className="tchart-title">{chart.title || 'Chart'}</span>
        <button type="button" className="tchart-toggle" onClick={() => setTable(t => !t)}>{table ? 'Chart' : 'Table'}</button>
      </figcaption>
      {table ? <div className="tchart-table-wrap"><DataTable chart={chart} /></div> : (
        <div className="tchart-plot">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${chart.type} chart: ${chart.title}`}>
            {chart.type === 'pie' ? <Pie chart={chart} setTip={setTip} /> : <Cartesian chart={chart} setTip={setTip} />}
          </svg>
          <Tooltip tip={tip} />
        </div>
      )}
      <Legend items={legend} />
      {chart.note && <div className="tchart-note">{chart.note}</div>}
    </figure>
  )
}
