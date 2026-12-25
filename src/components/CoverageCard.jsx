import { useState } from 'react'
import { DOMAINS, bucket, domainPct, streaks, recentGaps, missingDomains, trend } from '../coverage'
import { dayLabel } from '../time'

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const DOW = ['M','T','W','T','F','S','S']
const SHADE = ['#1a1f2e', 'rgba(240,184,61,0.40)', 'rgba(52,196,124,0.50)', 'rgba(52,196,124,0.88)']
const SHADE_LABEL = ['no data', '1-2 domains', '3-4 domains', 'all 5']
const HEALTH_REASON = { not_closed: 'window still open', unresolved_gap: 'unresolved gap' }
const mono = { fontFamily: 'var(--mono)' }

function parse(date) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
const iso = dt => dt.toISOString().slice(0, 10)

/** Week rows (Mon..Sun) covering the given days. */
function buildWeeks(days) {
  if (!days.length) return []
  const map = Object.fromEntries(days.map(d => [d.date, d]))
  const first = parse(days[0].date)
  const last = parse(days[days.length - 1].date)
  const cur = new Date(first)
  cur.setUTCDate(cur.getUTCDate() - ((first.getUTCDay() + 6) % 7))
  const weeks = []
  let prev = -1
  while (cur <= last) {
    const m = cur.getUTCMonth()
    const cells = []
    for (let i = 0; i < 7; i++) {
      cells.push({ date: iso(cur), data: map[iso(cur)] || null })
      cur.setUTCDate(cur.getUTCDate() + 1)
    }
    weeks.push({ cells, label: m !== prev ? MONTHS[m] : '' })
    prev = m
  }
  return weeks
}

function Spark({ values }) {
  if (!values.length) return null
  const w = 90, h = 18, step = w / Math.max(values.length - 1, 1)
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(h - 2 - v * (h - 4)).toFixed(1)}`).join(' ')
  return (
    <svg width={w} height={h} style={{ flexShrink: 0 }} aria-hidden="true">
      <polyline points={pts} fill="none" stroke="var(--green)" strokeWidth="1.2" opacity="0.8" />
    </svg>
  )
}

function Tile({ label, value, sub }) {
  return (
    <div style={{ flex: '1 1 110px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '6px', padding: '10px 12px' }}>
      <div style={{ ...mono, fontSize: '9px', letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--text-dim)' }}>{label}</div>
      <div style={{ ...mono, fontSize: '20px', color: 'var(--text-hi)', marginTop: '2px' }}>{value}</div>
      {sub && <div style={{ fontSize: '10px', color: 'var(--text-dim)' }}>{sub}</div>}
    </div>
  )
}

export default function CoverageCard({ heatmap, loading, error }) {
  const [range, setRange] = useState('90')
  const [tip, setTip] = useState(null)

  if (error) {
    return (
      <div className="card" style={{ marginBottom: '24px' }}>
        <div className="card-title">Data Collection Coverage</div>
        <div style={{ ...mono, fontSize: '12px', color: 'var(--red)' }}>{error}</div>
      </div>
    )
  }

  const all = heatmap?.days ?? []
  const shown = range === 'all' ? all : all.slice(-90)
  const weeks = buildWeeks(shown)
  const full = all.filter(d => d.score === 5).length
  const any = all.filter(d => d.score > 0).length
  const { current, longest } = streaks(all)
  const last30 = all.slice(-30)
  const monthKey = all.length ? all[all.length - 1].date.slice(0, 7) : ''
  const thisMonth = all.filter(d => d.date.startsWith(monthKey) && d.score === 5).length
  const gaps = recentGaps(all)

  return (
    <div className="card" style={{ marginBottom: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
        <div>
          <div className="card-title" style={{ marginBottom: '4px' }}>Data Collection Coverage</div>
          {loading
            ? <span style={{ ...mono, fontSize: '12px', color: 'var(--text-dim)' }}>Loading…</span>
            : <span style={{ fontSize: '12px', color: 'var(--text-dim)' }}>{full} fully-complete {full === 1 ? 'day' : 'days'} of {any} with any data</span>}
        </div>
        <div style={{ display: 'flex', gap: '4px' }}>
          {[['90', '90 days'], ['all', 'All time']].map(([k, l]) => (
            <button key={k} onClick={() => setRange(k)} className={range === k ? 'btn btn-primary' : 'btn'}
              style={{ fontSize: '11px', padding: '3px 10px' }}>{l}</button>
          ))}
        </div>
      </div>

      {!loading && !weeks.length && <div style={{ ...mono, fontSize: '12px', color: 'var(--text-dim)' }}>No daily_summary rows yet.</div>}

      {weeks.length > 0 && (
        <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {/* Calendar: fixed readable width, cells flex to fill it */}
          <div style={{ flex: '0 1 300px', minWidth: '240px', width: '100%', maxWidth: '300px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '30px repeat(7, 1fr)', gap: '3px', marginBottom: '3px' }}>
              <div />
              {DOW.map((d, i) => <div key={i} style={{ ...mono, fontSize: '9px', color: 'var(--text-dim)', textAlign: 'center' }}>{d}</div>)}
            </div>
            <div style={{ maxHeight: range === 'all' ? '420px' : 'none', overflowY: range === 'all' ? 'auto' : 'visible' }}>
              {weeks.map((w, wi) => (
                <div key={wi} style={{ display: 'grid', gridTemplateColumns: '30px repeat(7, 1fr)', gap: '3px', marginBottom: '3px', alignItems: 'center' }}>
                  <div style={{ ...mono, fontSize: '9px', color: 'var(--text-dim)', textAlign: 'right', paddingRight: '4px' }}>{w.label}</div>
                  {w.cells.map((c, ci) => (
                    <div key={ci}
                      style={{ aspectRatio: '1', borderRadius: '3px', background: c.data ? SHADE[bucket(c.data.score)] : '#0d0f14', border: '1px solid rgba(255,255,255,.04)' }}
                      onMouseEnter={e => c.data && setTip({ x: e.clientX, y: e.clientY, day: c.data })}
                      onMouseMove={e => c.data && setTip(t => (t ? { ...t, x: e.clientX, y: e.clientY } : null))}
                      onMouseLeave={() => setTip(null)} />
                  ))}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '10px' }}>
              {SHADE.map((c, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <div style={{ width: '12px', height: '12px', borderRadius: '2px', background: c, border: '1px solid rgba(255,255,255,.06)' }} />
                  <span style={{ ...mono, fontSize: '10px', color: 'var(--text-dim)' }}>{SHADE_LABEL[i]}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right panel: stats, per-domain bars, gaps */}
          <div style={{ flex: '1 1 320px', minWidth: '260px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <Tile label="Current streak" value={current} sub={current === 1 ? 'full day' : 'full days'} />
              <Tile label="Longest streak" value={longest} sub="full days" />
              <Tile label="This month" value={thisMonth} sub="full days" />
            </div>

            <div>
              <div style={{ ...mono, fontSize: '9px', letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: '8px' }}>
                Per domain · last 30 days / all time
              </div>
              {DOMAINS.map(k => {
                const p30 = domainPct(last30, k), pAll = domainPct(all, k)
                return (
                  <div key={k} style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '7px' }}>
                    <span style={{ ...mono, fontSize: '11px', color: 'var(--text)', width: '58px' }}>{k}</span>
                    <div style={{ flex: 1, height: '8px', background: 'var(--border)', borderRadius: '4px', overflow: 'hidden' }}>
                      <div style={{ width: `${p30}%`, height: '100%', background: p30 >= 90 ? 'var(--green)' : p30 >= 60 ? 'var(--yellow)' : 'var(--red)' }} />
                    </div>
                    <span style={{ ...mono, fontSize: '11px', color: 'var(--text-hi)', width: '44px', textAlign: 'right' }}>{p30}%</span>
                    <span style={{ ...mono, fontSize: '10px', color: 'var(--text-dim)', width: '44px', textAlign: 'right' }}>{pAll}%</span>
                    <Spark values={trend(all, k)} />
                  </div>
                )
              })}
            </div>

            <div>
              <div style={{ ...mono, fontSize: '9px', letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: '8px' }}>
                Recent incomplete days
              </div>
              {gaps.length === 0
                ? <div style={{ fontSize: '12px', color: 'var(--text-dim)' }}>None. Every recent day is complete.</div>
                : gaps.map(g => (
                  <div key={g.date} style={{ display: 'flex', gap: '10px', ...mono, fontSize: '11px', marginBottom: '4px' }}>
                    <span style={{ color: 'var(--text-hi)', width: '104px' }}>{dayLabel(g.date)}</span>
                    <span style={{ color: 'var(--text-dim)' }}>
                      missing {missingDomains(g).map(k => (k === 'health' && HEALTH_REASON[g.health_reason] ? `health (${HEALTH_REASON[g.health_reason]})` : k)).join(', ')}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {tip && (
        <div style={{ position: 'fixed', left: tip.x + 14, top: tip.y - 12, background: 'var(--surface)', border: '1px solid var(--border2)', borderRadius: '5px', padding: '8px 12px', ...mono, fontSize: '11px', color: 'var(--text)', zIndex: 1000, pointerEvents: 'none', whiteSpace: 'nowrap', boxShadow: '0 4px 16px rgba(0,0,0,.4)' }}>
          <div style={{ color: 'var(--text-hi)', fontWeight: 600, marginBottom: '5px' }}>{dayLabel(tip.day.date)}</div>
          {DOMAINS.map(k => {
            const v = tip.day[`${k}_complete`]
            return (
              <div key={k} style={{ color: v ? 'var(--green)' : 'var(--text-dim)', marginBottom: '2px' }}>
                {v ? '✓' : '○'} {k}
                {k === 'health' && !v && HEALTH_REASON[tip.day.health_reason] && <span style={{ color: 'var(--yellow)' }}> ({HEALTH_REASON[tip.day.health_reason]})</span>}
              </div>
            )
          })}
          <div style={{ marginTop: '5px', color: 'var(--text-dim)', borderTop: '1px solid var(--border)', paddingTop: '5px' }}>
            score: <span style={{ color: 'var(--text-hi)' }}>{tip.day.score}/5</span>
          </div>
        </div>
      )}
    </div>
  )
}
