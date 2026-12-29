import { useState } from 'react'
import { usePolling } from '../../hooks/usePolling'
import { dayLabel } from '../../time'
import { Card, DayChart, Legend, Segmented } from '../../ui'
import HealthScreen from './HealthScreen'

const OPTIONS = ['14 days', '30 days', '60 days']

/** Sleep, steps, exercise and heart rate, one place per day, each with one sentence saying what it shows. */
export default function TrendsPage() {
  const [range, setRange] = useState(OPTIONS[0])
  const { data, error } = usePolling(`/api/v1/health/trends?days=${parseInt(range, 10)}`, 300000)

  return (
    <HealthScreen data={data} error={error}>
      <Segmented label="Period" options={OPTIONS} value={range} onChange={setRange} />
      {data && (
        <>
          <p className="tn-foot">
            {dayLabel(data.from)} to {dayLabel(data.to)} · days follow the trip&rsquo;s time zone ({data.timezone}). Tap or drag on a chart for one day.
          </p>
          <div className="tn-grid">
            {data.charts.map((c) => {
              const flagged = c.points.some((p) => p.flagged)
              return (
                <Card key={c.key} title={c.title}>
                  <p>{c.sentence}</p>
                  {c.max_label && <div className="tn-ends"><span>Highest {c.max_label}</span>{c.min_label && <span>Lowest {c.min_label}</span>}</div>}
                  {/* A new period starts again from the latest day. */}
                  <DayChart key={data.days} kind={c.kind} series={c.series} points={c.points} label={`${c.title}. ${c.sentence}`} />
                  <div className="tn-ends"><span>{dayLabel(data.from)}</span><span>{dayLabel(data.to)}</span></div>
                  {(c.series.length > 1 || flagged) && (
                    <Legend items={[...(c.series.length > 1 ? c.series : []), ...(flagged ? [{ label: 'Partly recorded, left out', tone: 'orange' }] : [])]} />
                  )}
                </Card>
              )
            })}
          </div>
        </>
      )}
    </HealthScreen>
  )
}
