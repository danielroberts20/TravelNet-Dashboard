import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { usePolling } from '../../hooks/usePolling'
import { dayLabel } from '../../time'
import { Bar, Button, Card, Fold, Line, Row, Stat } from '../../ui'
import CostSheet from './CostSheet'
import { FinanceScreen, useNotice } from './FinanceScreen'

const LOOKS = { received: ['wallet', 'green'], transactions: ['list', 'blue'], named: ['check', 'indigo'] }

/** What was spent in the last 30 days, in sterling: the total and its line, the weekly story, categories, merchants. */
export default function SpendingPage() {
  const page = usePolling('/api/v1/finance/spending', 60000)
  const [search, setSearch] = useSearchParams()
  const [notice, say] = useNotice()
  // The old Tools address opens the form straight away.
  const [adding, setAdding] = useState(search.get('add') === 'cost-of-living')
  const data = page.data
  const closeForm = () => { setAdding(false); if (search.has('add')) setSearch({}, { replace: true }) }

  return (
    <FinanceScreen data={data} error={page.error}>
      {data && (
        <>
          <Card tone="green">
            <div className="tn-stat-label">{data.spent.label}</div>
            <div className="tn-big">{data.spent.value}</div>
            <div className="tn-foot">{data.spent.note}</div>
            {data.spent.after && <div className="tn-foot">{data.spent.after}</div>}
            <Line tone="green" values={data.daily.map((d) => d.gbp)} label="Spending on each day" />
            <div className="tn-ends">
              <span>{dayLabel(data.daily[0]?.day)}</span>
              <span>{dayLabel(data.daily[data.daily.length - 1]?.day)}</span>
            </div>
            {data.peak && <p className="tn-foot">Most in one day: {data.peak.text} on {dayLabel(data.peak.day)}</p>}
          </Card>

          {data.overall && (
            <Card title={`Since ${dayLabel(data.overall.since)}`}>
              <div className="tn-rows">
                <Row title="Spent" value={data.overall.spent} />
                <Row title="Paid back" sub="By friends, and refunds" value={data.overall.paid_back} />
                <Row title="After paybacks" value={data.overall.after} />
              </div>
            </Card>
          )}

          {data.story && (
            <Card tone="trevor" title="Trevor’s weekly story">
              <p className="tn-foot">
                {data.story.week_to && `Week to ${dayLabel(data.story.week_to)} · `}written {data.story.made_ago}
              </p>
              <p>{data.story.summary}</p>
              {(data.story.reasons.length > 0 || data.story.uncertainty) && (
                <Fold label="Details">
                  {data.story.reasons.map((r) => <p key={r}>{r}</p>)}
                  {data.story.uncertainty && <p>{data.story.uncertainty}</p>}
                </Fold>
              )}
            </Card>
          )}

          <div className="tn-grid">
            <Card title="Categories">
              {data.categories.length === 0 && <p className="tn-foot">No spending in this period.</p>}
              <div className="tn-bars">
                {data.categories.map((c) => (
                  <Bar key={c.label} label={`${c.label} × ${c.count}`} value={c.value} share={c.share} tone="green" />
                ))}
              </div>
            </Card>
            <Card title="Top merchants">
              <div className="tn-rows tn-wrap">
                {data.merchants.length === 0 && <p className="tn-foot">No spending in this period.</p>}
                {data.merchants.map((m, i) => (
                  <Row key={`${i}-${m.name}`} title={m.name} value={m.value}
                    sub={`${m.count} payment${m.count === 1 ? '' : 's'}${m.versions > 1 ? ` · ${m.versions} versions` : ''}`} />
                ))}
              </div>
            </Card>
          </div>

          <div className="tn-grid tn-stats tn-stats-3">
            {data.tiles.map((t) => (
              <Stat key={t.key} icon={LOOKS[t.key]?.[0] || 'wallet'} tone={LOOKS[t.key]?.[1]} label={t.label} value={t.value}
                note={t.since ? `Since ${dayLabel(t.since)}` : t.note} />
            ))}
          </div>

          <Card title="Cost of living">
            <p className="tn-foot">The price indices used to compare one country or city with another.</p>
            <div className="tn-actions">
              <Button kind="tinted" onClick={() => setAdding(true)}>Add cost of living</Button>
            </div>
          </Card>
        </>
      )}
      {adding && <CostSheet onClose={closeForm} onSaved={say} />}
      {notice}
    </FinanceScreen>
  )
}
