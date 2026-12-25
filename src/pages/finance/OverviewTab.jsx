import { Card } from '../../components/Card'
import SpendStoryCard from './SpendStoryCard'
import { StatTile } from '../../components/StatTile'
import { money, sparkPoints } from '../../hubStatus'
import { dayLabel } from '../../time'

/** Spend and totals for the last `spend_days` days, in sterling, with the biggest categories and merchants. */
export default function OverviewTab({ summary }) {
  if (!summary) return <div className="dim">Loading…</div>
  const { window: w, totals, daily_spend: daily, spend_by_category: cats, top_merchants: merchants, names } = summary
  const days = summary.spend_days
  const max = Math.max(...cats.map((c) => c.gbp), 1)
  const values = daily.map((d) => d.gbp)
  const average = values.length ? values.reduce((a, b) => a + b, 0) / days : 0

  return (
    <div>
      <SpendStoryCard />
      <div className="grid grid-4" style={{ marginBottom: 20 }}>
        <StatTile label={`Spent, ${days} days`} value={money(w.spent)} sub={`about ${money(average)} a day`} />
        <StatTile label={`Received, ${days} days`} value={money(w.received)} sub="excluding transfers between accounts" />
        <StatTile label="Transactions" value={totals.n.toLocaleString()} sub={totals.first ? `since ${dayLabel(totals.first)}` : ''} />
        <StatTile label="Named" value={String(names.named)} sub={`${names.rules} rule${names.rules === 1 ? '' : 's'}`} />
      </div>

      <div className="grid grid-2" style={{ marginBottom: 20 }}>
        <Card title={`Daily spend, last ${days} days`}>
          {values.length === 0 ? <span className="dim">No spending in this period.</span> : (
            <svg viewBox="0 0 240 48" role="img" aria-label="Daily spend line" style={{ width: '100%', height: 90 }}
                 preserveAspectRatio="none">
              <polyline points={sparkPoints(values)} fill="none" stroke="var(--accent)" strokeWidth="1.5"
                        vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          <div className="dim" style={{ fontSize: 11 }}>
            {daily.length ? `${dayLabel(daily[0].day)} to ${dayLabel(daily[daily.length - 1].day)}` : ''}
          </div>
        </Card>

        <Card title="Top merchants">
          {merchants.length === 0 && <span className="dim">Nothing yet.</span>}
          {merchants.map((m) => (
            <div key={m.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0' }}>
              <span style={{ wordBreak: 'break-word' }}>{m.name} <span className="dim">× {m.n}</span></span>
              <span className="mono">{money(m.gbp)}</span>
            </div>
          ))}
        </Card>
      </div>

      <Card title="Spend by category">
        {cats.length === 0 && <span className="dim">Nothing yet.</span>}
        {cats.map((c) => (
          <div key={c.category} style={{ margin: '8px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
              <span>{c.category} <span className="dim">× {c.n}</span></span>
              <span className="mono">{money(c.gbp)}</span>
            </div>
            <div className="progress-bar-bg"><div className="progress-bar-fill" style={{ width: `${(c.gbp / max) * 100}%` }} /></div>
          </div>
        ))}
      </Card>
    </div>
  )
}
