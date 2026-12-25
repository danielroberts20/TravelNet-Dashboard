import { Link } from 'react-router-dom'
import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { StatTile } from '../../components/StatTile'
import { Time } from '../../components/Time'
import { usePolling } from '../../hooks/usePolling'
import { gapVariant, minutesLabel } from '../../hubStatus'
import { dayLabel } from '../../time'

/** Stacked bars: fixes per day from each source. One bar per day, scaled to the busiest day. */
function DailyBars({ daily }) {
  if (!daily.length) return <span className="dim">No fixes in this period.</span>
  const max = Math.max(...daily.map((d) => d.overland + d.shortcuts), 1)
  const w = 8
  const H = 70
  return (
    <svg viewBox={`0 0 ${daily.length * w} ${H}`} role="img" aria-label="Fixes per day" preserveAspectRatio="none"
         style={{ width: '100%', height: 100 }}>
      {daily.map((d, i) => {
        const o = (d.overland / max) * (H - 4)
        const s = (d.shortcuts / max) * (H - 4)
        return (
          <g key={d.day}>
            <title>{`${dayLabel(d.day)}: ${d.overland} overland, ${d.shortcuts} shortcuts`}</title>
            <rect x={i * w + 1} y={H - o} width={w - 2} height={o} fill="var(--accent)" />
            <rect x={i * w + 1} y={H - o - s} width={w - 2} height={s} fill="var(--blue, #3d8ef0)" />
          </g>
        )
      })}
    </svg>
  )
}

/** Gaps with a likely reason, fixes per day, noise flags, places waiting for a name and the geocode backlog. */
export default function QualityTab() {
  const { data, error, loading } = usePolling('/api/location/quality', 120000)
  if (error && !data) return <Card><span style={{ color: 'var(--red)' }}>Could not load data quality: {error}</span></Card>
  if (loading || !data) return <div className="dim">Loading…</div>
  const { gaps, daily, noise, unnamed_places: unnamed } = data
  const unknownGaps = gaps.filter((g) => g.reason === 'Unknown').length

  return (
    <div>
      <div className="grid grid-4" style={{ marginBottom: 20 }}>
        <StatTile label={`Gaps, ${data.gap_days} days`} value={String(gaps.length)}
                  sub={gaps.length ? `${data.gap_total_hours} h silent · ${unknownGaps} unexplained` : `none over ${data.gap_hours} h`} />
        <StatTile label={`Noise flagged, ${data.quality_days} days`} value={noise.total.toLocaleString()} sub="fixes ignored by distances" />
        <StatTile label="Address lookups waiting" value={String(data.geocode_backlog)} sub="places not yet geocoded" />
        <StatTile label="Unnamed places" value={String(unnamed.length)} sub="visited, no label" />
      </div>

      <Card title={`Fixes per day, last ${data.quality_days} days`} style={{ marginBottom: 18 }}>
        <DailyBars daily={daily} />
        <div className="dim" style={{ fontSize: 11 }}>
          <span style={{ color: 'var(--accent)' }}>■</span> Overland &nbsp;
          <span style={{ color: 'var(--blue, #3d8ef0)' }}>■</span> Shortcuts
          {daily.length ? ` · ${dayLabel(daily[0].day)} to ${dayLabel(daily[daily.length - 1].day)}` : ''}
        </div>
      </Card>

      <Card title={`Gaps of ${data.gap_hours} hours or more, last ${data.gap_days} days`} style={{ marginBottom: 18 }}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>From</th><th>Silent for</th><th>Likely reason</th></tr></thead>
            <tbody>
              {gaps.length === 0 && <tr><td colSpan={3} className="dim">No gaps. The phone has reported throughout.</td></tr>}
              {gaps.map((g) => (
                <tr key={g.start}>
                  <td className="mono"><Time value={g.start} /></td>
                  <td className="mono">{minutesLabel(g.hours * 60)}</td>
                  <td><Badge variant={gapVariant(g.reason)}>{g.reason}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid grid-2">
        <Card title={`Noise flags, last ${data.quality_days} days`}>
          {noise.by_reason.length === 0 && <span className="dim">Nothing flagged.</span>}
          {noise.by_reason.map((n) => (
            <div key={`${n.tier}-${n.reason}`} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
              <span>tier {n.tier} · {n.reason.replaceAll('_', ' ')}</span><span className="mono">{n.n.toLocaleString()}</span>
            </div>
          ))}
        </Card>
        <Card title="Visited places with no name">
          {unnamed.length === 0 && <span className="dim">Every visited place has a name.</span>}
          {unnamed.map((p) => (
            <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0' }}>
              <span>{p.near || 'Unknown area'} <span className="dim">× {p.visit_count} · {minutesLabel(p.total_time_mins)}</span></span>
              <Link to={`/location/places?place=${p.id}`}>Name it</Link>
            </div>
          ))}
        </Card>
      </div>
    </div>
  )
}
