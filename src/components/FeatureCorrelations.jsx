import { useEffect, useMemo, useRef, useState } from 'react'
import { apiJson } from '../api'
import { Time } from './Time'
import {
  VIEWS, LAGS, FDR_Q, FAMILY_LABEL, cellsToMap, getCell, rho, cellState, corrColor, formatR, formatQ, orderFeatures,
  familyBands, describe, strongestRobust, extent, fitLine, isSignificant,
} from '../mlCorrelations'
import { dayLabel } from '../time'

// Feature correlations on the ML page. Written nightly by TravelNet's compute-feature-correlations flow; method and
// rules are on the docs page travelnet/reference/correlations.md. Plain SVG: the Dashboard has no chart library.

const COUNTRY_COLORS = ['var(--accent)', 'var(--orange)', 'var(--green)', 'var(--yellow)', 'var(--red)', '#b07cf0', '#4fd1c5']
const mono = { fontFamily: 'var(--mono)' }
const dim = { color: 'var(--text-dim)' }

function Segmented({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} style={{ display: 'inline-flex', border: '1px solid var(--border2)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
      {options.map(o => (
        <button key={String(o.key)} type="button" title={o.hint || ''} aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          style={{
            ...mono, fontSize: '11px', padding: '5px 10px', border: 'none', cursor: 'pointer',
            background: value === o.key ? 'var(--accent-lo)' : 'transparent',
            color: value === o.key ? 'var(--accent)' : 'var(--text-dim)',
          }}>{o.label}</button>
      ))}
    </div>
  )
}

function Toggle({ checked, onChange, children }) {
  return (
    <label style={{ ...mono, fontSize: '11px', ...dim, display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      {children}
    </label>
  )
}

function Badge({ tone = 'dim', children }) {
  const tones = {
    green: { background: 'var(--green-lo)', color: 'var(--green)' },
    yellow: { background: 'var(--yellow-lo)', color: 'var(--yellow)' },
    dim: { background: 'var(--border)', color: 'var(--text-dim)' },
  }
  return <span style={{ ...tones[tone], ...mono, fontSize: '10px', padding: '1px 6px', borderRadius: '3px', whiteSpace: 'nowrap' }}>{children}</span>
}

function cellBadges(cell, fx, fy) {
  const out = []
  if (cell?.robust) out.push(<Badge key="r" tone="green">robust</Badge>)
  if (cell?.structural) out.push(<Badge key="s">{cell.feature_x === cell.feature_y ? 'persistence' : 'by construction'}</Badge>)
  if (fx?.calendar_proxy || fy?.calendar_proxy) out.push(<Badge key="c" tone="yellow">tracks the calendar</Badge>)
  return out
}

// ── Heatmap ──────────────────────────────────────────────────────────────────

function Heatmap({ ordered, maps, view, lag, method, showStructural, significantOnly, focus, setFocus, onSelect, selected }) {
  const [hover, setHover] = useState(null)
  const wrapRef = useRef(null)
  const n = ordered.length
  const CELL = Math.max(11, Math.min(18, Math.floor(560 / Math.max(n, 1))))
  const LABEL_W = 140, TOP = 110
  const W = LABEL_W + n * CELL + 4, H = TOP + n * CELL + 4
  const map = maps[view]
  const bands = familyBands(ordered)
  const opts = { method, showStructural, significantOnly }
  const visible = (i, j) => (lag === 1 ? true : j < i)

  const cellAt = (i, j) => getCell(map, ordered[i].key, ordered[j].key, lag)

  const onKeyDown = e => {
    const [i, j] = focus || [lag === 1 ? 0 : 1, 0]
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    if (moves[e.key]) {
      e.preventDefault()
      let ni = Math.min(n - 1, Math.max(0, i + moves[e.key][0]))
      let nj = Math.min(n - 1, Math.max(0, j + moves[e.key][1]))
      if (lag === 0 && nj >= ni) { if (e.key === 'ArrowRight') nj = ni - 1; else if (e.key === 'ArrowUp') ni = nj + 1 }
      if (lag === 0 && ni === 0) ni = 1
      setFocus([ni, Math.max(0, nj)])
    } else if ((e.key === 'Enter' || e.key === ' ') && focus) {
      e.preventDefault()
      onSelect(ordered[focus[0]].key, ordered[focus[1]].key)
    }
  }

  const tip = hover || (focus ? { i: focus[0], j: focus[1], kb: true } : null)
  const tipCell = tip ? cellAt(tip.i, tip.j) : null

  return (
    <div ref={wrapRef} style={{ position: 'relative', overflowX: 'auto' }}>
      <svg width={W} height={H} tabIndex={0} role="grid" onKeyDown={onKeyDown} onMouseLeave={() => setHover(null)}
        aria-label="Feature correlation matrix. Arrow keys move between cells, Enter opens a cell."
        style={{ display: 'block', outline: 'none' }}>
        <defs>
          <pattern id="corr-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke="var(--border2)" strokeWidth="1.5" />
          </pattern>
        </defs>

        {ordered.map((f, j) => (
          <text key={'c' + f.key} transform={`translate(${LABEL_W + j * CELL + CELL / 2},${TOP - 6}) rotate(-60)`}
            style={{ ...mono, fontSize: '10px', fill: tip && tip.j === j ? 'var(--text-hi)' : 'var(--text-dim)' }}>
            {f.label}{lag === 1 ? ' →' : ''}
          </text>
        ))}
        {ordered.map((f, i) => (
          <text key={'r' + f.key} x={LABEL_W - 6} y={TOP + i * CELL + CELL / 2 + 3.5} textAnchor="end"
            style={{ ...mono, fontSize: '10px', fill: tip && tip.i === i ? 'var(--text-hi)' : 'var(--text-dim)' }}>
            {f.label}
          </text>
        ))}

        {ordered.map((fx, i) => ordered.map((fy, j) => {
          if (!visible(i, j)) return null
          const c = cellAt(i, j)
          const state = cellState(c, opts)
          const x = LABEL_W + j * CELL, y = TOP + i * CELL
          const r = rho(c, method)
          let fill = 'var(--surface)'
          if (state === 'value') fill = corrColor(r)
          else if (state === 'structural') fill = 'var(--border2)'
          else if (state === 'insufficient') fill = 'url(#corr-hatch)'
          const isSel = selected && selected.x === fx.key && selected.y === fy.key
          const isFocus = focus && focus[0] === i && focus[1] === j
          return (
            <g key={fx.key + '|' + fy.key} style={{ cursor: c ? 'pointer' : 'default' }}
              onMouseEnter={e => setHover({ i, j })}
              onClick={() => { setFocus([i, j]); onSelect(fx.key, fy.key) }}>
              <rect x={x + 0.5} y={y + 0.5} width={CELL - 1} height={CELL - 1} fill={fill}
                stroke={isSel || isFocus ? 'var(--text-hi)' : c?.robust && state === 'value' ? 'rgba(232,237,248,.75)' : 'none'}
                strokeWidth={isSel || isFocus ? 1.6 : 1} />
              {state === 'value' && isSignificant(c) && (
                <circle cx={x + CELL / 2} cy={y + CELL / 2} r={Math.max(1.4, CELL / 9)} fill="rgba(232,237,248,.9)" />
              )}
            </g>
          )
        }))}

        {bands.slice(1).map(b => (
          <g key={'b' + b.family}>
            <line x1={LABEL_W} x2={LABEL_W + n * CELL} y1={TOP + b.start * CELL} y2={TOP + b.start * CELL} stroke="var(--border2)" />
            <line y1={TOP} y2={TOP + n * CELL} x1={LABEL_W + b.start * CELL} x2={LABEL_W + b.start * CELL} stroke="var(--border2)" />
          </g>
        ))}
      </svg>

      {tip && (tipCell || !tip.kb) && (
        <Tooltip cell={tipCell} fx={ordered[tip.i]} fy={ordered[tip.j]} maps={maps} lag={lag} view={view} method={method}
          left={Math.min(LABEL_W + (tip.j + 1) * CELL + 10, W - 250)} top={TOP + tip.i * CELL} />
      )}
    </div>
  )
}

function Tooltip({ cell, fx, fy, maps, lag, view, method, left, top }) {
  const pairLabel = lag === 1 ? `${fx.label} today → ${fy.label} tomorrow` : `${fx.label} ↔ ${fy.label}`
  const sym = method === 'pearson' ? 'r' : 'ρ'
  return (
    <div style={{
      position: 'absolute', left, top, zIndex: 5, pointerEvents: 'none', width: '240px',
      background: 'var(--surface)', border: '1px solid var(--border2)', borderRadius: 'var(--radius)',
      padding: '8px 10px', boxShadow: '0 4px 16px rgba(0,0,0,.4)', fontSize: '11px',
    }}>
      <div style={{ color: 'var(--text-hi)', marginBottom: '4px' }}>{pairLabel}</div>
      {!cell || rho(cell, method) === null ? (
        <div style={{ ...mono, ...dim }}>{cell ? `Not enough shared days (${cell.n})` : 'No data'}</div>
      ) : (
        <div style={{ ...mono, lineHeight: 1.7 }}>
          <div>{sym} <span style={{ color: 'var(--text-hi)' }}>{formatR(rho(cell, method))}</span>
            {method === 'spearman' && <span style={dim}> [{formatR(cell.ci_low)}, {formatR(cell.ci_high)}]</span>}</div>
          <div style={dim}>{cell.n} days · effective {cell.n_eff ? Math.round(cell.n_eff) : '—'} · q {formatQ(cell.q_value)}</div>
          <div style={dim}>
            {VIEWS.filter(v => v.key !== view).map(v => {
              const o = getCell(maps[v.key], cell.feature_x, cell.feature_y, lag)
              return <span key={v.key} style={{ marginRight: '8px' }}>{v.label.toLowerCase()} {formatR(rho(o, method))}</span>
            })}
          </div>
        </div>
      )}
      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>{cellBadges(cell, fx, fy)}</div>
    </div>
  )
}

function Legend() {
  const stops = [-1, -0.5, 0, 0.5, 1]
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', ...mono, fontSize: '10px', ...dim, margin: '10px 0 4px' }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
        opposite
        <span style={{ display: 'inline-flex' }}>
          {stops.map(s => <span key={s} style={{ width: '18px', height: '10px', background: corrColor(s) }} />)}
        </span>
        together
      </span>
      <span>● significant (q &lt; {FDR_Q})</span>
      <span><span style={{ display: 'inline-block', width: '9px', height: '9px', border: '1px solid rgba(232,237,248,.75)', verticalAlign: '-1px' }} /> robust</span>
      <span><svg width="10" height="10" style={{ verticalAlign: '-1px' }}><rect width="10" height="10" fill="url(#corr-hatch)" stroke="var(--border2)" /></svg> not enough days</span>
    </div>
  )
}

// ── Detail drawer ────────────────────────────────────────────────────────────

function Scatter({ points, fx, fy, view, lag }) {
  const W = 440, H = 280, L = 52, B = 36, T = 10, R = 12
  const countries = [...new Set(points.map(p => p.country || '?'))]
  const color = c => COUNTRY_COLORS[countries.indexOf(c || '?') % COUNTRY_COLORS.length]
  const [x0, x1] = extent(points.map(p => p.x)), [y0, y1] = extent(points.map(p => p.y))
  const sx = v => L + (v - x0) / (x1 - x0) * (W - L - R)
  const sy = v => H - B - (v - y0) / (y1 - y0) * (H - B - T)
  const line = fitLine(points)
  const vs = view === 'day_to_day' ? ' vs normal' : view === 'within_country' ? '' : ''
  const unit = f => (f?.unit ? ` (${f.unit})` : '')
  const ticks = (a, b) => [a, (a + b) / 2, b]
  const fmt = v => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2))
  return (
    <div>
      <svg width={W} height={H} role="img" aria-label={`Scatter of ${fx.label} against ${fy.label}`} style={{ display: 'block', maxWidth: '100%' }}>
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="var(--border2)" />
        <line x1={L} x2={L} y1={T} y2={H - B} stroke="var(--border2)" />
        {ticks(x0, x1).map((t, i) => <text key={'x' + i} x={sx(t)} y={H - B + 14} textAnchor="middle" style={{ ...mono, fontSize: '9px', fill: 'var(--text-dim)' }}>{fmt(t)}</text>)}
        {ticks(y0, y1).map((t, i) => <text key={'y' + i} x={L - 6} y={sy(t) + 3} textAnchor="end" style={{ ...mono, fontSize: '9px', fill: 'var(--text-dim)' }}>{fmt(t)}</text>)}
        {view === 'day_to_day' && x0 < 0 && x1 > 0 && <line x1={sx(0)} x2={sx(0)} y1={T} y2={H - B} stroke="var(--border)" strokeDasharray="3 3" />}
        {view === 'day_to_day' && y0 < 0 && y1 > 0 && <line x1={L} x2={W - R} y1={sy(0)} y2={sy(0)} stroke="var(--border)" strokeDasharray="3 3" />}
        {points.map(p => (
          <circle key={p.date} cx={sx(p.x)} cy={sy(p.y)} r={3} fill={color(p.country)} fillOpacity={0.7}>
            <title>{`${dayLabel(p.date)}${p.country ? ' · ' + p.country.toUpperCase() : ''}\n${fx.label}: ${fmt(p.x)}\n${fy.label}${lag === 1 ? ' (next day)' : ''}: ${fmt(p.y)}`}</title>
          </circle>
        ))}
        {line && <line x1={sx(x0)} x2={sx(x1)} y1={sy(line.intercept + line.slope * x0)} y2={sy(line.intercept + line.slope * x1)}
          stroke="var(--text-hi)" strokeOpacity={0.6} strokeWidth={1.2} />}
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" style={{ fontSize: '10px', fill: 'var(--text-dim)' }}>{fx.label}{vs}{view === 'day_to_day' ? '' : unit(fx)}</text>
        <text transform={`translate(12,${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle" style={{ fontSize: '10px', fill: 'var(--text-dim)' }}>
          {fy.label}{lag === 1 ? ' next day' : ''}{vs}{view === 'day_to_day' ? '' : unit(fy)}</text>
      </svg>
      <div style={{ display: 'flex', gap: '10px', ...mono, fontSize: '10px', ...dim, marginTop: '4px' }}>
        {countries.map(c => <span key={c}><span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: color(c), marginRight: '4px' }} />{c === '?' ? 'unknown' : c.toUpperCase()}</span>)}
        <span>{points.length} days</span>
      </div>
    </div>
  )
}

function History({ history }) {
  const vals = history.filter(h => h.rho !== null)
  if (vals.length < 2) return <div style={{ ...mono, fontSize: '10px', ...dim }}>History builds up as nightly runs accumulate ({vals.length} so far).</div>
  const W = 220, H = 44, P = 4
  const xs = i => P + i * (W - 2 * P) / (vals.length - 1)
  const ys = v => P + (1 - (v + 1) / 2) * (H - 2 * P)
  const band = vals.map((h, i) => `${xs(i)},${ys(h.ci_high ?? h.rho)}`).join(' ') + ' ' +
    vals.map((h, i) => `${xs(vals.length - 1 - i)},${ys(vals[vals.length - 1 - i].ci_low ?? vals[vals.length - 1 - i].rho)}`).join(' ')
  return (
    <div>
      <div style={{ ...mono, fontSize: '10px', ...dim, marginBottom: '2px' }}>How it formed ({vals.length} kept runs, same-day ρ with 95% CI)</div>
      <svg width={W} height={H} role="img" aria-label="Correlation over time">
        <line x1={P} x2={W - P} y1={ys(0)} y2={ys(0)} stroke="var(--border2)" strokeDasharray="2 3" />
        <polygon points={band} fill="var(--accent-lo)" />
        <polyline points={vals.map((h, i) => `${xs(i)},${ys(h.rho)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth={1.5} />
      </svg>
    </div>
  )
}

function Detail({ sel, featuresByKey, maps, view, lag, method, onClose }) {
  const [pair, setPair] = useState(null)
  const [history, setHistory] = useState(null)
  const [err, setErr] = useState('')
  const fx = featuresByKey[sel.x], fy = featuresByKey[sel.y]
  useEffect(() => {
    setPair(null); setErr('')
    const q = `x=${encodeURIComponent(sel.x)}&y=${encodeURIComponent(sel.y)}&view=${view}`
    apiJson(`/api/ml/correlations/pair?${q}&lag=${lag}`).then(setPair).catch(e => setErr(e.message))
    if (lag === 0) apiJson(`/api/ml/correlations/history?${q}`).then(d => setHistory(d.history || [])).catch(() => setHistory([]))
    else setHistory(null)
  }, [sel.x, sel.y, view, lag])
  const cell = getCell(maps[view], sel.x, sel.y, lag)
  const sentence = cell ? describe(cell, fx, fy, { view, lag, method }) : null
  return (
    <div style={{ marginTop: '16px', borderTop: '1px solid var(--border)', paddingTop: '14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}>
        <div style={{ color: 'var(--text-hi)', fontSize: '13px' }}>
          {fx?.label} {lag === 1 ? 'today → ' : '↔ '}{fy?.label}{lag === 1 ? ' tomorrow' : ''}
          <span style={{ marginLeft: '8px', display: 'inline-flex', gap: '4px' }}>{cellBadges(cell, fx, fy)}</span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
      </div>
      {sentence && <p style={{ fontSize: '12px', margin: '8px 0 12px', lineHeight: 1.6 }}>{sentence}</p>}
      {cell && rho(cell, method) === null && <p style={{ ...mono, fontSize: '11px', ...dim }}>Not enough shared days yet ({cell.n}).</p>}
      <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div>
          {err && <div style={{ ...mono, fontSize: '11px', color: 'var(--red)' }}>{err}</div>}
          {!pair && !err && <div style={{ ...mono, fontSize: '11px', ...dim }}>Loading…</div>}
          {pair && pair.points.length > 0 && fx && fy && <Scatter points={pair.points} fx={fx} fy={fy} view={view} lag={lag} />}
          {pair && pair.points.length === 0 && <div style={{ ...mono, fontSize: '11px', ...dim }}>No shared days.</div>}
        </div>
        <div style={{ minWidth: '240px' }}>
          <table style={{ fontSize: '11px', marginBottom: '12px' }}>
            <thead><tr><th>View</th><th>ρ</th><th>95% CI</th><th>r</th><th>days</th><th>q</th></tr></thead>
            <tbody>
              {VIEWS.map(v => {
                const c = getCell(maps[v.key], sel.x, sel.y, lag)
                return (
                  <tr key={v.key} style={{ color: v.key === view ? 'var(--text-hi)' : undefined }}>
                    <td>{v.label}</td>
                    <td style={mono}>{formatR(c?.spearman_rho)}</td>
                    <td style={{ ...mono, ...dim }}>{c?.ci_low !== null && c?.ci_low !== undefined ? `${formatR(c.ci_low)} to ${formatR(c.ci_high)}` : '—'}</td>
                    <td style={mono}>{formatR(c?.pearson_r)}</td>
                    <td style={mono}>{c?.n ?? '—'}</td>
                    <td style={mono}>{formatQ(c?.q_value)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {cell && <div style={{ ...mono, fontSize: '10px', ...dim, marginBottom: '10px' }}>
            effective sample {cell.n_eff ? Math.round(cell.n_eff) : '—'} of {cell.n} days ·
            split-half {cell.split_half_ok === null || cell.split_half_ok === undefined ? 'n/a' : cell.split_half_ok ? 'agrees' : 'disagrees'}
          </div>}
          {lag === 0 && history && <History history={history} />}
        </div>
      </div>
    </div>
  )
}

// ── Section ──────────────────────────────────────────────────────────────────

// `initial` ({0: response, 1: response}), `initialSelection` and `initialLag` let a server-side render show a loaded state.
export default function FeatureCorrelations({ initial = {}, initialSelection = null, initialLag = 0 }) {
  const [lag, setLag] = useState(initialLag)
  const [view, setView] = useState('day_to_day')
  const [method, setMethod] = useState('spearman')
  const [showStructural, setShowStructural] = useState(false)
  const [significantOnly, setSignificantOnly] = useState(false)
  const [sameFamily, setSameFamily] = useState(false)
  const [data, setData] = useState(initial)
  const [error, setError] = useState('')
  const [sel, setSel] = useState(initialSelection)
  const [focus, setFocus] = useState(null)

  useEffect(() => {
    if (data[lag]) return
    apiJson(`/api/ml/correlations?lag=${lag}`)
      .then(d => setData(prev => ({ ...prev, [lag]: d })))
      .catch(e => setError(e.message))
  }, [lag])

  const d = data[lag]
  const ordered = useMemo(() => orderFeatures(d?.features || [], d?.families || []), [d])
  const featuresByKey = useMemo(() => Object.fromEntries((d?.features || []).map(f => [f.key, f])), [d])
  const maps = useMemo(() => Object.fromEntries(VIEWS.map(v => [v.key, cellsToMap(d?.columns || [], d?.views?.[v.key] || [])])), [d])
  const top = useMemo(() => strongestRobust(maps.day_to_day, featuresByKey, { lag, crossFamilyOnly: !sameFamily }), [maps, featuresByKey, lag, sameFamily])

  const changeLag = l => { setLag(l); setSel(null); setFocus(null) }

  return (
    <>
      <div style={{ marginBottom: '8px' }}><span className="card-title">Feature Correlations</span></div>
      <div className="card" style={{ marginBottom: '24px' }}>
        {error && <div style={{ ...mono, fontSize: '12px', color: 'var(--red)' }}>{error}</div>}
        {!d && !error && <div style={{ ...mono, fontSize: '12px', ...dim }}>Loading…</div>}
        {d && d.status !== 'ok' && (
          <div style={{ fontSize: '12px', ...dim, lineHeight: 1.6 }}>
            No correlation run yet. TravelNet's <code>compute-feature-correlations</code> flow runs daily at 09:40 trip
            time, after the daily summary; it can also be started by hand from the Schedule page.
          </div>
        )}
        {d && d.status === 'ok' && (
          <>
            <div style={{ fontSize: '12px', ...dim, marginBottom: '12px', lineHeight: 1.6 }}>
              Last run <Time value={d.run.finished_at} /> · {d.run.days_used} days · {ordered.length} features
              {d.transit_days_excluded ? ` · ${d.transit_days_excluded} transit days left out` : ''}.
              Associations only: a strong number says two things moved together, never that one caused the other.
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '6px' }}>
              <Segmented label="View" options={VIEWS} value={view} onChange={setView} />
              <Segmented label="Lag" options={LAGS} value={lag} onChange={changeLag} />
              <Segmented label="Method" options={[{ key: 'spearman', label: 'Spearman ρ' }, { key: 'pearson', label: 'Pearson r' }]} value={method} onChange={setMethod} />
              <Toggle checked={significantOnly} onChange={setSignificantOnly}>significant only</Toggle>
              <Toggle checked={showStructural} onChange={setShowStructural}>show related-by-definition pairs</Toggle>
            </div>
            <div style={{ fontSize: '11px', ...dim, marginBottom: '6px' }}>
              {VIEWS.find(v => v.key === view)?.hint}.
              {lag === 1 && ' Rows are today, columns are tomorrow. Sleep on a date is the night that ended that morning.'}
            </div>
            <Legend />

            <Heatmap ordered={ordered} maps={maps} view={view} lag={lag} method={method} showStructural={showStructural}
              significantOnly={significantOnly} focus={focus} setFocus={setFocus} selected={sel}
              onSelect={(x, y) => setSel({ x, y })} />

            {sel && <Detail sel={sel} featuresByKey={featuresByKey} maps={maps} view={view} lag={lag} method={method} onClose={() => setSel(null)} />}

            <div style={{ marginTop: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '6px' }}>
                <div style={{ color: 'var(--text-hi)', fontSize: '12px' }}>
                  Strongest robust relationships ({lag === 1 ? 'next day' : 'same day'}, day to day)
                </div>
                <Toggle checked={sameFamily} onChange={setSameFamily}>include same-family pairs</Toggle>
              </div>
              {top.length === 0 ? (
                <div style={{ ...mono, fontSize: '11px', ...dim }}>None yet.</div>
              ) : (
                <ol style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.7 }}>
                  {top.map(c => (
                    <li key={c.feature_x + c.feature_y}>
                      <a href="#" onClick={e => { e.preventDefault(); setView('day_to_day'); setSel({ x: c.feature_x, y: c.feature_y }) }}
                        style={{ color: 'inherit' }}>
                        {describe(c, featuresByKey[c.feature_x], featuresByKey[c.feature_y], { view: 'day_to_day', lag })}
                      </a>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <details style={{ marginTop: '16px', fontSize: '11px', ...dim }}>
              <summary style={{ cursor: 'pointer' }}>Method and left-out features</summary>
              <div style={{ lineHeight: 1.7, marginTop: '8px', maxWidth: '760px' }}>
                <p>Each value counts only once its area is settled: health after its window closes and with no
                  unresolved gap in its group, spend, location and weather once their day is complete. Spearman ρ
                  (ranks) is the headline; Pearson r is alongside. The 95% interval and q use an effective sample
                  size that allows for slow-moving values, and q corrects for testing many pairs (Benjamini–Hochberg).
                  A pair needs at least {d.run.params?.min_pairs ?? 30} shared days. <b>Robust</b> means significant
                  day to day, the same sign within each country, and the same sign in both halves of the trip.
                  Families: {(d.families || []).map(f => FAMILY_LABEL[f] || f).join(', ')}.</p>
                {Object.keys(d.excluded || {}).length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                    {Object.entries(d.excluded).map(([k, why]) => <li key={k}><code>{k}</code>: {why}</li>)}
                  </ul>
                )}
              </div>
            </details>
          </>
        )}
      </div>
    </>
  )
}
