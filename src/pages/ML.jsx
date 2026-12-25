import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { apiJson } from '../api'
import FeatureCorrelations from '../components/FeatureCorrelations'
import CoverageCard from '../components/CoverageCard'
import { dayLabel } from '../time'

// ── Static data ───────────────────────────────────────────────────────────────

const PHASES = [
  { label: 'Pre-departure' },
  { label: 'Australia baseline' },
  { label: 'First transition' },
  { label: 'Mid-trip' },
  { label: 'Post-trip' },
]

const MODEL_REGISTRY = [
  { model: 'Feature Correlations',             phase: 1, requirement: '30 shared days per pair',   status: 'Deployed',            eta: 'Now' },
  { model: 'Transport Mode Classifier',        phase: 1, requirement: '60+ days GPS',              status: 'Planned',             eta: 'Australia (month 2)' },
  { model: 'Spend Anomaly Detection',          phase: 1, requirement: '60 days spend',             status: 'Planned',             eta: 'Australia (month 2)' },
  { model: 'Movement Novelty Score',           phase: 1, requirement: 'Day 1+',                    status: 'Planned',             eta: 'Australia (month 1)' },
  { model: 'ATL/CTL Fitness Load',             phase: 1, requirement: 'Day 1+',                    status: 'Active — populating', eta: 'Now' },
  { model: 'Sleep Quality Regression',         phase: 1, requirement: '90 days',                   status: 'Planned',             eta: 'Australia (month 3)' },
  { model: 'HMM Travel Phase Segmentation',    phase: 2, requirement: '100+ days',                 status: 'Planned',             eta: 'Post-Australia' },
  { model: 'Settling-In Curve',                phase: 2, requirement: 'First transition',          status: 'Planned',             eta: 'Post-Australia' },
  { model: 'Circadian Rhythm / Jet Lag',       phase: 2, requirement: 'First timezone crossing',   status: 'Planned',             eta: 'Post-Australia' },
  { model: 'Budget Trajectory (GP)',           phase: 2, requirement: '60 days spend',             status: 'Planned',             eta: 'Post-Australia' },
  { model: 'Day Embeddings Autoencoder',       phase: 3, requirement: '200+ days',                 status: 'Planned',             eta: 'Mid-trip' },
  { model: 'Destination Behavioural Signature',phase: 3, requirement: '3+ countries',              status: 'Planned',             eta: 'Mid-trip' },
  { model: 'Causal Wellbeing Graph',           phase: 3, requirement: '200+ days',                 status: 'Planned',             eta: 'Mid-trip' },
  { model: 'Social Pattern Detection',         phase: 3, requirement: '200+ days',                 status: 'Planned',             eta: 'Mid-trip' },
  { model: 'Purchasing Power Model',           phase: 4, requirement: 'Full trip',                 status: 'Planned',             eta: 'Post-trip' },
]

const DOMAIN_STYLE = {
  location: { background: 'var(--accent-lo)', color: 'var(--accent)' },
  health:   { background: 'var(--green-lo)',  color: 'var(--green)'  },
  ml:       { background: 'var(--orange-lo)', color: 'var(--orange)' },
}

const STATUS_STYLE = {
  'Planned':             { background: 'var(--border)',    color: 'var(--text-dim)' },
  'Active — populating': { background: 'var(--green-lo)', color: 'var(--green)'   },
  'Training':            { background: 'var(--yellow-lo)',color: 'var(--yellow)'  },
  'Deployed':            { background: 'var(--green-lo)', color: 'var(--green)'   },
}

const DOMAINS_LIST = ['location', 'health', 'ml']
const DOMAIN_LABEL = { location: 'Location', health: 'Health', ml: 'ML Outputs' }

// ── Helpers ───────────────────────────────────────────────────────────────────

// ── Phase stepper ─────────────────────────────────────────────────────────────

function PhaseIndicator({ current = 0 }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap', marginTop: '20px', gap: 0 }}>
      {PHASES.map((phase, i) => {
        const done   = i < current
        const active = i === current
        const future = i > current
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
              <div style={{
                width: '28px', height: '28px', borderRadius: '50%', flexShrink: 0,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: 'var(--mono)', fontSize: '11px', fontWeight: 600,
                background: done || active ? 'var(--accent)' : 'var(--border)',
                border: active ? '2px solid var(--accent)' : '2px solid transparent',
                color: done || active ? '#fff' : 'var(--text-dim)',
                opacity: future ? 0.4 : 1,
                boxShadow: active ? '0 0 10px rgba(61,142,240,.4)' : 'none',
              }}>
                {done ? '✓' : i}
              </div>
              <div style={{
                fontSize: '10px', fontFamily: 'var(--mono)', textAlign: 'center',
                maxWidth: '72px', lineHeight: 1.35,
                color: active ? 'var(--accent)' : done ? 'var(--text)' : 'var(--text-dim)',
                opacity: future ? 0.4 : 1,
              }}>
                {phase.label}
              </div>
            </div>
            {i < PHASES.length - 1 && (
              <div style={{
                width: '36px', height: '2px', flexShrink: 0, marginTop: '13px',
                background: done ? 'var(--accent)' : 'var(--border2)',
              }} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Sparkline (inline SVG, no library) ───────────────────────────────────────

function Sparkline({ values = [] }) {
  const nums = values.filter(v => v !== null && v !== undefined)
  if (!nums.length) {
    return <span style={{ fontSize: '10px', color: 'var(--text-dim)', fontFamily: 'var(--mono)' }}>No data yet</span>
  }
  const W = 60, H = 20, PAD = 2
  const min = Math.min(...nums)
  const max = Math.max(...nums)
  const range = max - min || 1
  const iw = W - PAD * 2
  const ih = H - PAD * 2
  const step = values.length > 1 ? iw / (values.length - 1) : iw

  const toXY = (v, i) => [PAD + i * step, PAD + ih - ((v - min) / range) * ih]

  // Collect contiguous non-null segments
  const segments = []
  let cur = []
  values.forEach((v, i) => {
    if (v === null || v === undefined) {
      if (cur.length) { segments.push(cur); cur = [] }
    } else {
      cur.push([...toXY(v, i), v])
    }
  })
  if (cur.length) segments.push(cur)

  return (
    <svg width={W} height={H} style={{ display: 'block', overflow: 'visible' }}>
      {segments.map((seg, si) => {
        if (seg.length === 1)
          return <circle key={si} cx={seg[0][0]} cy={seg[0][1]} r={1.5} fill="var(--accent)" />
        const d = seg.map((p, pi) => `${pi === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
        return <path key={si} d={d} stroke="var(--accent)" strokeWidth={1.5} fill="none" strokeLinejoin="round" />
      })}
      {values.map((v, i) => {
        if (v === null || v === undefined) return null
        const [x, y] = toXY(v, i)
        return <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r={1.5} fill="var(--accent)" />
      })}
    </svg>
  )
}

// ── Coverage bar ──────────────────────────────────────────────────────────────

function CoverageBar({ pct }) {
  const color = pct === 0 ? 'var(--text-dim)' : pct < 50 ? 'var(--yellow)' : 'var(--green)'
  const fill  = pct === 0 ? 'var(--border)'   : pct < 50 ? 'var(--yellow)' : 'var(--green)'
  return (
    <div style={{ marginBottom: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
        <span style={{ fontSize: '10px', color: 'var(--text-dim)', fontFamily: 'var(--mono)' }}>coverage</span>
        <span style={{ fontSize: '10px', color, fontFamily: 'var(--mono)', fontWeight: 600 }}>{pct}%</span>
      </div>
      <div style={{ height: '3px', background: 'var(--border2)', borderRadius: '2px', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${pct}%`, background: fill, borderRadius: '2px' }} />
      </div>
    </div>
  )
}

// ── Feature card ──────────────────────────────────────────────────────────────

function FeatureCard({ feature }) {
  const ds     = DOMAIN_STYLE[feature.domain] || DOMAIN_STYLE.ml
  const isText = 'top_values' in feature
  const dim    = feature.coverage_pct === 0

  return (
    <div style={{
      background: 'var(--surface)', border: '1px solid var(--border)',
      borderRadius: 'var(--radius)', padding: '12px 14px',
      opacity: dim ? 0.55 : 1, display: 'flex', flexDirection: 'column', gap: '6px',
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '6px' }}>
        <code style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-hi)', fontWeight: 600, wordBreak: 'break-all' }}>
          {feature.column}
        </code>
        <span style={{ ...ds, fontSize: '10px', fontFamily: 'var(--mono)', padding: '1px 6px', borderRadius: '3px', whiteSpace: 'nowrap', flexShrink: 0 }}>
          {feature.domain}
        </span>
      </div>

      <CoverageBar pct={feature.coverage_pct} />

      {isText ? (
        feature.top_values && feature.top_values.length > 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
            {feature.top_values.map(tv => (
              <span key={tv.value} style={{
                background: 'var(--border)', color: 'var(--text-dim)',
                fontSize: '10px', fontFamily: 'var(--mono)', padding: '1px 5px', borderRadius: '3px',
              }}>
                {tv.value} <span style={{ opacity: 0.6 }}>×{tv.count}</span>
              </span>
            ))}
          </div>
        ) : (
          <span style={{ fontSize: '10px', color: 'var(--text-dim)', fontFamily: 'var(--mono)' }}>No values yet</span>
        )
      ) : (
        feature.mean !== null ? (
          <div style={{ display: 'flex', gap: '10px' }}>
            {[['min', feature.min], ['avg', feature.mean], ['max', feature.max]].map(([lbl, val]) => (
              <div key={lbl}>
                <div style={{ fontSize: '9px', color: 'var(--text-dim)', fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em' }}>{lbl}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-hi)', fontFamily: 'var(--mono)' }}>{val ?? '—'}</div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ height: '24px' }} />
        )
      )}

      <Sparkline values={feature.recent || []} />
    </div>
  )
}

// ── Section 3: Feature readiness ──────────────────────────────────────────────

function FeatureReadiness({ features, loading, error }) {
  if (error) {
    return (
      <div className="card" style={{ marginBottom: '24px' }}>
        <div className="card-title">ML Feature Pipeline</div>
        <div style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--red)' }}>{error}</div>
      </div>
    )
  }

  return (
    <div className="card" style={{ marginBottom: '24px' }}>
      <div style={{ marginBottom: '16px' }}>
        <div className="card-title" style={{ marginBottom: '4px' }}>ML Feature Pipeline</div>
        <span style={{ fontSize: '12px', color: 'var(--text-dim)' }}>
          daily_summary columns required by ML models
        </span>
      </div>

      {loading && (
        <div style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--text-dim)' }}>Loading…</div>
      )}

      {!loading && features !== null && features.length === 0 && (
        <div style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--text-dim)' }}>
          No ML columns found in daily_summary.
        </div>
      )}

      {!loading && features && features.length > 0 && DOMAINS_LIST.map(domain => {
        const group = features.filter(f => f.domain === domain)
        if (!group.length) return null
        return (
          <div key={domain} style={{ marginBottom: '20px' }}>
            <div style={{
              fontSize: '11px', fontFamily: 'var(--mono)', fontWeight: 600,
              letterSpacing: '.08em', textTransform: 'uppercase',
              color: (DOMAIN_STYLE[domain] || {}).color || 'var(--text-dim)',
              marginBottom: '10px',
            }}>
              {DOMAIN_LABEL[domain]}
            </div>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
              gap: '10px',
            }}>
              {group.map(f => <FeatureCard key={f.column} feature={f} />)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ── Section 4: ML table status ────────────────────────────────────────────────

function MLTableStatus({ tables, loading, error }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(true)

  if (error) {
    return (
      <div className="card" style={{ marginBottom: '24px' }}>
        <div className="card-title">ML Output Tables</div>
        <div style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--red)' }}>{error}</div>
      </div>
    )
  }

  const rows = tables?.tables ?? []
  const totalRows = rows.reduce((sum, t) => sum + (t.row_count || 0), 0)

  return (
    <div style={{ marginBottom: '24px' }}>
      <div style={{ marginBottom: '8px' }}>
        <span className="card-title">ML Output Tables</span>
      </div>

      <div>
        <div
          onClick={() => setOpen(o => !o)}
          style={{
            display: 'flex', alignItems: 'center', gap: '10px',
            padding: '9px 16px',
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: open ? 'var(--radius) var(--radius) 0 0' : 'var(--radius)',
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', fontWeight: 600, color: 'var(--text-hi)', flex: 1 }}>
            ML
          </span>
          {!loading && (
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-dim)' }}>
              {rows.length} {rows.length === 1 ? 'table' : 'tables'}
              {totalRows > 0 && <> · {totalRows.toLocaleString()} rows</>}
            </span>
          )}
          <span style={{
            color: 'var(--text-dim)', fontSize: '11px',
            display: 'inline-block',
            transition: 'transform .15s',
            transform: open ? 'rotate(0deg)' : 'rotate(-90deg)',
          }}>
            ▾
          </span>
        </div>

        {open && (
          <div style={{
            border: '1px solid var(--border)',
            borderTop: 'none',
            borderRadius: '0 0 var(--radius) var(--radius)',
            overflow: 'hidden',
          }}>
            <div className="table-wrap">
              <table style={{ margin: 0 }}>
                <thead>
                  <tr>
                    <th style={{ paddingLeft: '24px' }}>Table</th>
                    <th>Rows</th>
                    <th>Columns</th>
                    <th>Date Range</th>
                    <th>Last Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={5} style={{ color: 'var(--text-dim)', paddingLeft: '24px' }}>Loading…</td></tr>
                  ) : rows.length === 0 ? (
                    <tr><td colSpan={5} style={{ color: 'var(--text-dim)', paddingLeft: '24px' }}>No ml_ tables found.</td></tr>
                  ) : rows.map(t => {
                    const empty = t.row_count === 0
                    return (
                      <tr
                        key={t.name}
                        onClick={() => navigate(`/db/table/${encodeURIComponent(t.name)}`)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td style={{ color: 'var(--text-hi)', paddingLeft: '24px' }}>
                          {t.name}
                          {t.type === 'view' && (
                            <span className="badge badge-blue" style={{ marginLeft: '6px' }}>view</span>
                          )}
                        </td>
                        <td style={{ fontFamily: 'var(--mono)', fontSize: '12px' }}>
                          {empty ? <span style={{ color: 'var(--text-dim)' }}>—</span> : t.row_count.toLocaleString()}
                        </td>
                        <td className="dim" style={{ fontSize: '11px', maxWidth: '260px', whiteSpace: 'normal', lineHeight: 1.8 }}>
                          {t.cols.join(', ')}
                        </td>
                        <td style={{ fontFamily: 'var(--mono)', fontSize: '12px' }}>
                          {empty ? (
                            <span style={{
                              background: 'var(--yellow-lo)', color: 'var(--yellow)',
                              fontSize: '10px', padding: '2px 7px', borderRadius: '3px',
                              fontFamily: 'var(--mono)',
                            }}>
                              Awaiting data
                            </span>
                          ) : t.date_range ? (
                            <span style={{ color: 'var(--text-dim)' }}>
                              {dayLabel(t.date_range.min)} → {dayLabel(t.date_range.max)}
                            </span>
                          ) : '—'}
                        </td>
                        <td style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-dim)' }}>
                          {t.last_updated ? t.last_updated.slice(0, 19).replace('T', ' ') : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Section 5: Model registry (static) ───────────────────────────────────────

function ModelRegistry() {
  return (
    <>
      <div style={{ marginBottom: '8px' }}>
        <span className="card-title">Model Registry</span>
      </div>
      <div className="card" style={{ marginBottom: '24px' }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Phase</th>
                <th>Data Requirement</th>
                <th>Status</th>
                <th>ETA</th>
              </tr>
            </thead>
            <tbody>
              {MODEL_REGISTRY.map((m, i) => {
                const ss = STATUS_STYLE[m.status] || STATUS_STYLE['Planned']
                return (
                  <tr key={i}>
                    <td style={{ color: 'var(--text-hi)' }}>{m.model}</td>
                    <td style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {m.phase}
                    </td>
                    <td style={{ color: 'var(--text-dim)', fontSize: '12px' }}>{m.requirement}</td>
                    <td>
                      <span style={{
                        ...ss, fontSize: '11px', fontFamily: 'var(--mono)',
                        padding: '2px 8px', borderRadius: '3px', whiteSpace: 'nowrap',
                      }}>
                        {m.status}
                      </span>
                    </td>
                    <td style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-dim)' }}>
                      {m.eta}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function ML() {
  const [heatmap,     setHeatmap]     = useState(null)
  const [heatError,   setHeatError]   = useState('')
  const [features,    setFeatures]    = useState(null)
  const [featError,   setFeatError]   = useState('')
  const [tables,      setTables]      = useState(null)
  const [tablesError, setTablesError] = useState('')

  useEffect(() => {
    apiJson('/api/ml/completeness-heatmap')
      .then(setHeatmap)
      .catch(e => setHeatError(e.message))

    apiJson('/api/ml/daily-summary-features')
      .then(d => setFeatures(d.features ?? []))
      .catch(e => setFeatError(e.message))

    apiJson('/api/ml/tables')
      .then(setTables)
      .catch(e => setTablesError(e.message))
  }, [])

  return (
    <>
      <div className="page-header" style={{ marginBottom: '32px' }}>
        <h1>Machine Learning</h1>
        <p>Pipeline status and model readiness</p>
        <PhaseIndicator current={0} />
      </div>

      <CoverageCard
        heatmap={heatmap}
        loading={!heatmap && !heatError}
        error={heatError}
      />

      <FeatureReadiness
        features={features}
        loading={!features && !featError}
        error={featError}
      />

      <MLTableStatus
        tables={tables}
        loading={!tables && !tablesError}
        error={tablesError}
      />

      <ModelRegistry />

      <FeatureCorrelations />
    </>
  )
}
