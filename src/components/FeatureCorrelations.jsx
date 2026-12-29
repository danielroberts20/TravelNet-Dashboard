import { useEffect, useMemo, useRef, useState } from 'react'
import { apiJson } from '../api'
import { Time } from './Time'
import {
  VIEWS, LAGS, FDR_Q, FAMILY_LABEL, cellsToMap, getCell, rho, cellState, corrColor, formatR, formatQ, orderFeatures,
  familyBands, describe, extent, fitLine, isSignificant,
} from '../mlCorrelations'
import { dayLabel } from '../time'
import { Button, Check, Field, Fold, Pill, Segmented } from '../ui'

// Every pair of daily measures, on Insights, Connections. Written nightly by TravelNet's compute-feature-correlations
// flow; method and rules are on the docs page travelnet/reference/correlations.md. Plain SVG: there is no chart library.

const COUNTRY_COLORS = ['blue', 'orange', 'green', 'indigo', 'red', 'pink', 'teal'].map((c) => `var(--tn-${c})`)
const METHODS = [{ key: 'spearman', label: 'Spearman ρ' }, { key: 'pearson', label: 'Pearson r' }]

/** A segmented control over [{key, label}]. */
const Pick = ({ options, value, onChange, label }) => (
  <Segmented label={label} options={options.map((o) => o.label)} value={options.find((o) => o.key === value)?.label}
    onChange={(l) => onChange(options.find((o) => o.label === l).key)} />
)

function cellBadges(cell, fx, fy) {
  const out = []
  if (cell?.robust) out.push(<Pill key="r" tone="green">robust</Pill>)
  if (cell?.structural) out.push(<Pill key="s">{cell.feature_x === cell.feature_y ? 'persistence' : 'by construction'}</Pill>)
  if (fx?.calendar_proxy || fy?.calendar_proxy) out.push(<Pill key="c" tone="orange">tracks the calendar</Pill>)
  return out
}

// ── Heatmap ──────────────────────────────────────────────────────────────────

function Heatmap({ ordered, maps, view, lag, method, showStructural, significantOnly, focus, setFocus, onSelect, selected }) {
  const [hover, setHover] = useState(null)
  const wrapRef = useRef(null)
  const n = ordered.length
  const CELL = Math.max(16, Math.min(22, Math.floor(600 / Math.max(n, 1))))
  // Room for the longest name, about 6.5px a letter.
  const LABEL_W = Math.min(190, 16 + Math.max(0, ...ordered.map((f) => (f.label || '').length)) * 6.5), TOP = LABEL_W - 10
  const W = LABEL_W + n * CELL + TOP / 2 + 8, H = TOP + n * CELL + 4   // the last names lean past the cells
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
    <div ref={wrapRef} className="tn-matrix">
      <svg width={W} height={H} tabIndex={0} role="grid" onKeyDown={onKeyDown} onMouseLeave={() => setHover(null)}
        aria-label="Feature correlation matrix. Arrow keys move between cells, Enter opens a cell.">
        <defs>
          <pattern id="corr-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke="var(--tn-separator)" strokeWidth="1.5" />
          </pattern>
        </defs>

        {ordered.map((f, j) => (
          <text key={'c' + f.key} transform={`translate(${LABEL_W + j * CELL + CELL / 2},${TOP - 6}) rotate(-60)`}
            className={tip && tip.j === j ? 'tn-on' : undefined}>
            {f.label}{lag === 1 ? ' →' : ''}
          </text>
        ))}
        {ordered.map((f, i) => (
          <text key={'r' + f.key} x={LABEL_W - 6} y={TOP + i * CELL + CELL / 2 + 4} textAnchor="end"
            className={tip && tip.i === i ? 'tn-on' : undefined}>
            {f.label}
          </text>
        ))}

        {ordered.map((fx, i) => ordered.map((fy, j) => {
          if (!visible(i, j)) return null
          const c = cellAt(i, j)
          const state = cellState(c, opts)
          const x = LABEL_W + j * CELL, y = TOP + i * CELL
          const r = rho(c, method)
          let fill = 'var(--tn-surface-2)'
          if (state === 'value') fill = corrColor(r)
          else if (state === 'structural') fill = 'var(--tn-separator)'
          else if (state === 'insufficient') fill = 'url(#corr-hatch)'
          const isSel = selected && selected.x === fx.key && selected.y === fy.key
          const isFocus = focus && focus[0] === i && focus[1] === j
          return (
            <g key={fx.key + '|' + fy.key} style={{ cursor: c ? 'pointer' : 'default' }}
              onMouseEnter={e => setHover({ i, j })}
              onClick={() => { setFocus([i, j]); onSelect(fx.key, fy.key) }}>
              <rect x={x + 0.5} y={y + 0.5} width={CELL - 1} height={CELL - 1} fill={fill}
                stroke={isSel || isFocus || (c?.robust && state === 'value') ? 'var(--tn-text)' : 'none'}
                strokeWidth={isSel || isFocus ? 1.6 : 1} />
              {state === 'value' && isSignificant(c) && (
                <circle cx={x + CELL / 2} cy={y + CELL / 2} r={Math.max(1.4, CELL / 9)} fill="var(--tn-text)" />
              )}
            </g>
          )
        }))}

        {bands.slice(1).map(b => (
          <g key={'b' + b.family}>
            <line x1={LABEL_W} x2={LABEL_W + n * CELL} y1={TOP + b.start * CELL} y2={TOP + b.start * CELL} stroke="var(--tn-separator)" />
            <line y1={TOP} y2={TOP + n * CELL} x1={LABEL_W + b.start * CELL} x2={LABEL_W + b.start * CELL} stroke="var(--tn-separator)" />
          </g>
        ))}
      </svg>

      {tip && (tipCell || !tip.kb) && (
        <Tooltip cell={tipCell} fx={ordered[tip.i]} fy={ordered[tip.j]} maps={maps} lag={lag} view={view} method={method}
          left={Math.max(0, Math.min(LABEL_W + (tip.j + 1) * CELL + 10, W - 250))} top={TOP + tip.i * CELL} />
      )}
    </div>
  )
}

function Tooltip({ cell, fx, fy, maps, lag, view, method, left, top }) {
  const pairLabel = lag === 1 ? `${fx.label} today → ${fy.label} tomorrow` : `${fx.label} ↔ ${fy.label}`
  const sym = method === 'pearson' ? 'r' : 'ρ'
  return (
    <div className="tn-tip" style={{ left, top }}>
      <div><b>{pairLabel}</b></div>
      {!cell || rho(cell, method) === null ? (
        <div>{cell ? `Not enough shared days (${cell.n})` : 'No data'}</div>
      ) : (
        <>
          <div>{sym} {formatR(rho(cell, method))}
            {method === 'spearman' && ` [${formatR(cell.ci_low)}, ${formatR(cell.ci_high)}]`}</div>
          <div>{cell.n} days · effective {cell.n_eff ? Math.round(cell.n_eff) : '—'} · q {formatQ(cell.q_value)}</div>
          <div>
            {VIEWS.filter(v => v.key !== view).map(v => {
              const o = getCell(maps[v.key], cell.feature_x, cell.feature_y, lag)
              return <span key={v.key} style={{ marginRight: 8 }}>{v.label.toLowerCase()} {formatR(rho(o, method))}</span>
            })}
          </div>
        </>
      )}
      <div className="tn-badges">{cellBadges(cell, fx, fy)}</div>
    </div>
  )
}

function Legend() {
  const stops = [-1, -0.5, 0, 0.5, 1]
  return (
    <div className="tn-legend">
      <span>opposite {stops.map(s => <i key={s} style={{ background: corrColor(s), marginRight: 0, borderRadius: 0 }} />)} together</span>
      <span>● significant (q &lt; {FDR_Q})</span>
      <span>▢ outlined: robust</span>
      <span>▨ hatched: not enough days</span>
    </div>
  )
}

// ── Detail drawer ────────────────────────────────────────────────────────────

function Scatter({ points, fx, fy, view, lag }) {
  const W = 340, H = 280, L = 56, B = 40, T = 10, R = 16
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
      <svg className="tn-plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Scatter of ${fx.label} against ${fy.label}`}>
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="var(--tn-separator)" />
        <line x1={L} x2={L} y1={T} y2={H - B} stroke="var(--tn-separator)" />
        {ticks(x0, x1).map((t, i) => <text key={'x' + i} x={sx(t)} y={H - B + 16} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}>{fmt(t)}</text>)}
        {ticks(y0, y1).map((t, i) => <text key={'y' + i} x={L - 6} y={sy(t) + 4} textAnchor="end">{fmt(t)}</text>)}
        {view === 'day_to_day' && x0 < 0 && x1 > 0 && <line x1={sx(0)} x2={sx(0)} y1={T} y2={H - B} stroke="var(--tn-separator)" strokeDasharray="3 3" />}
        {view === 'day_to_day' && y0 < 0 && y1 > 0 && <line x1={L} x2={W - R} y1={sy(0)} y2={sy(0)} stroke="var(--tn-separator)" strokeDasharray="3 3" />}
        {points.map(p => (
          <circle key={p.date} cx={sx(p.x)} cy={sy(p.y)} r={3} fill={color(p.country)} fillOpacity={0.7}>
            <title>{`${dayLabel(p.date)}${p.country ? ' · ' + p.country.toUpperCase() : ''}\n${fx.label}: ${fmt(p.x)}\n${fy.label}${lag === 1 ? ' (next day)' : ''}: ${fmt(p.y)}`}</title>
          </circle>
        ))}
        {line && <line x1={sx(x0)} x2={sx(x1)} y1={sy(line.intercept + line.slope * x0)} y2={sy(line.intercept + line.slope * x1)}
          stroke="var(--tn-text)" strokeOpacity={0.6} strokeWidth={1.2} />}
        <text x={(L + W - R) / 2} y={H - 5} textAnchor="middle">{fx.label}{vs}{view === 'day_to_day' ? '' : unit(fx)}</text>
        <text transform={`translate(13,${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle">
          {fy.label}{lag === 1 ? ' next day' : ''}{vs}{view === 'day_to_day' ? '' : unit(fy)}</text>
      </svg>
      <div className="tn-legend">
        {countries.map(c => <span key={c}><i style={{ background: color(c), borderRadius: '50%' }} />{c === '?' ? 'unknown' : c.toUpperCase()}</span>)}
        <span>{points.length} days</span>
      </div>
    </div>
  )
}

function History({ history }) {
  const vals = history.filter(h => h.rho !== null)
  if (vals.length < 2) return <p className="tn-foot">History builds up as nightly runs accumulate ({vals.length} so far).</p>
  const W = 220, H = 44, P = 4
  const xs = i => P + i * (W - 2 * P) / (vals.length - 1)
  const ys = v => P + (1 - (v + 1) / 2) * (H - 2 * P)
  const band = vals.map((h, i) => `${xs(i)},${ys(h.ci_high ?? h.rho)}`).join(' ') + ' ' +
    vals.map((h, i) => `${xs(vals.length - 1 - i)},${ys(vals[vals.length - 1 - i].ci_low ?? vals[vals.length - 1 - i].rho)}`).join(' ')
  return (
    <>
      <h4 className="tn-sub">How it formed ({vals.length} kept runs, same-day ρ with 95% CI)</h4>
      <svg className="tn-plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Correlation over time" style={{ maxWidth: 300 }}>
        <line x1={P} x2={W - P} y1={ys(0)} y2={ys(0)} stroke="var(--tn-separator)" strokeDasharray="2 3" />
        <polygon points={band} fill="var(--tn-blue)" fillOpacity="0.2" />
        <polyline points={vals.map((h, i) => `${xs(i)},${ys(h.rho)}`).join(' ')} fill="none" stroke="var(--tn-blue)" strokeWidth={1.5} />
      </svg>
    </>
  )
}

function Detail({ sel, featuresByKey, maps, view, lag, method, onClose, reveal }) {
  const [pair, setPair] = useState(null)
  const [history, setHistory] = useState(null)
  const [err, setErr] = useState('')
  const ref = useRef(null)
  const fx = featuresByKey[sel.x], fy = featuresByKey[sel.y]
  useEffect(() => {
    setPair(null); setErr('')
    const q = `x=${encodeURIComponent(sel.x)}&y=${encodeURIComponent(sel.y)}&view=${view}`
    apiJson(`/api/ml/correlations/pair?${q}&lag=${lag}`).then(setPair).catch(e => setErr(e.message))
    if (lag === 0) apiJson(`/api/ml/correlations/history?${q}`).then(d => setHistory(d.history || [])).catch(() => setHistory([]))
    else setHistory(null)
  }, [sel.x, sel.y, view, lag])
  // Picked from the list above: bring the answer into view.
  useEffect(() => {
    if (reveal) ref.current?.scrollIntoView({ block: 'start' })
  }, [reveal])
  const cell = getCell(maps[view], sel.x, sel.y, lag)
  const sentence = cell ? describe(cell, fx, fy, { view, lag, method }) : null
  return (
    <div ref={ref} className="tn-item">
      <div className="tn-card-head">
        <h3 className="tn-headline">{fx?.label} {lag === 1 ? 'today → ' : '↔ '}{fy?.label}{lag === 1 ? ' tomorrow' : ''}</h3>
        <Button kind="plain" onClick={onClose}>Close</Button>
      </div>
      <div className="tn-badges">{cellBadges(cell, fx, fy)}</div>
      {sentence && <p className="tn-note">{sentence}</p>}
      {cell && rho(cell, method) === null && <p className="tn-note">Not enough shared days yet ({cell.n}).</p>}
      {err && <p className="tn-note tn-tone-red">{err}</p>}
      {!pair && !err && <p className="tn-foot">Loading…</p>}
      {pair && pair.points.length > 0 && fx && fy && <Scatter points={pair.points} fx={fx} fy={fy} view={view} lag={lag} />}
      {pair && pair.points.length === 0 && <p className="tn-foot">No shared days.</p>}
      <div className="tn-table-wrap">
        <table className="tn-table tn-nowrap">
          <thead><tr><th>View</th><th>ρ</th><th>95% CI</th><th>r</th><th>days</th><th>q</th></tr></thead>
          <tbody>
            {VIEWS.map(v => {
              const c = getCell(maps[v.key], sel.x, sel.y, lag)
              return (
                <tr key={v.key}>
                  <td>{v.key === view ? <b>{v.label}</b> : v.label}</td>
                  <td>{formatR(c?.spearman_rho)}</td>
                  <td>{c?.ci_low !== null && c?.ci_low !== undefined ? `${formatR(c.ci_low)} to ${formatR(c.ci_high)}` : '—'}</td>
                  <td>{formatR(c?.pearson_r)}</td>
                  <td>{c?.n ?? '—'}</td>
                  <td>{formatQ(c?.q_value)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {cell && <p className="tn-foot">
        Effective sample {cell.n_eff ? Math.round(cell.n_eff) : '—'} of {cell.n} days ·
        split-half {cell.split_half_ok === null || cell.split_half_ok === undefined ? 'n/a' : cell.split_half_ok ? 'agrees' : 'disagrees'}
      </p>}
      {lag === 0 && history && <History history={history} />}
    </div>
  )
}

// ── Section ──────────────────────────────────────────────────────────────────

// `initial` ({0: response, 1: response}), `initialSelection` and `initialLag` let a server-side render show a loaded state.
export default function FeatureCorrelations({ initial = {}, initialSelection = null, initialLag = 0, reveal = false }) {
  const [lag, setLag] = useState(initialLag)
  const [view, setView] = useState('day_to_day')
  const [method, setMethod] = useState('spearman')
  const [showStructural, setShowStructural] = useState(false)
  const [significantOnly, setSignificantOnly] = useState(false)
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

  const changeLag = l => { setLag(l); setSel(null); setFocus(null) }

  if (error) return <p className="tn-note tn-tone-red">{error}</p>
  if (!d) return <p className="tn-foot">Loading…</p>
  if (d.status !== 'ok') return <p className="tn-note">No correlation run yet.</p>

  // A phone's matrix cells are small, so a pair can also be picked by name.
  const choose = (side) => (e) => {
    const next = { x: sel?.x || ordered[0].key, y: sel?.y || ordered[1]?.key, [side]: e.target.value }
    setSel(next)
  }
  const options = ordered.map(f => <option key={f.key} value={f.key}>{f.label}</option>)

  return (
    <>
      <p className="tn-foot">
        Last run <Time value={d.run.finished_at} /> · {d.run.days_used} days · {ordered.length} features
        {d.transit_days_excluded ? ` · ${d.transit_days_excluded} transit ${d.transit_days_excluded === 1 ? 'day' : 'days'} left out` : ''}.
        Associations only: a strong number says two things moved together, never that one caused the other.
      </p>
      <div className="tn-stack">
        <Pick label="View" options={VIEWS} value={view} onChange={setView} />
        <Pick label="Lag" options={LAGS} value={lag} onChange={changeLag} />
        <Pick label="Method" options={METHODS} value={method} onChange={setMethod} />
      </div>
      <Check label="Significant only" checked={significantOnly} onChange={setSignificantOnly} />
      <Check label="Show pairs related by definition" checked={showStructural} onChange={setShowStructural} />
      <p className="tn-foot">
        {VIEWS.find(v => v.key === view)?.hint}.
        {lag === 1 && ' Rows are today, columns are tomorrow. Sleep on a date is the night that ended that morning.'}
      </p>
      <div className="tn-fields">
        <Field label={lag === 1 ? 'Today' : 'First measure'} as="select" value={sel?.x || ''} onChange={choose('x')}>
          <option value="" disabled>Choose…</option>{options}
        </Field>
        <Field label={lag === 1 ? 'Tomorrow' : 'Second measure'} as="select" value={sel?.y || ''} onChange={choose('y')}>
          <option value="" disabled>Choose…</option>{options}
        </Field>
      </div>

      {sel && <Detail sel={sel} featuresByKey={featuresByKey} maps={maps} view={view} lag={lag} method={method}
        reveal={reveal} onClose={() => setSel(null)} />}

      <Legend />
      <Heatmap ordered={ordered} maps={maps} view={view} lag={lag} method={method} showStructural={showStructural}
        significantOnly={significantOnly} focus={focus} setFocus={setFocus} selected={sel}
        onSelect={(x, y) => setSel({ x, y })} />

      <Fold label="Method and left-out features">
        <div>
          <p>Each value counts only once its area is settled: health after its window closes and with no
            unresolved gap in its group, spend, location and weather once their day is complete. Spearman ρ
            (ranks) is the headline; Pearson r is alongside. The 95% interval and q use an effective sample
            size that allows for slow-moving values, and q corrects for testing many pairs (Benjamini–Hochberg).
            A pair needs at least {d.run.params?.min_pairs ?? 30} shared days. <b>Robust</b> means significant
            day to day, the same sign within each country, and the same sign in both halves of the trip.
            Families: {(d.families || []).map(f => FAMILY_LABEL[f] || f).join(', ')}.</p>
          {Object.keys(d.excluded || {}).length > 0 && (
            <ul>{Object.entries(d.excluded).map(([k, why]) => <li key={k}><code>{k}</code>: {why}</li>)}</ul>
          )}
        </div>
      </Fold>
    </>
  )
}
