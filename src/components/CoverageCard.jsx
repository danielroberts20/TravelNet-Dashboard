import { useState } from 'react'
import { DOMAINS, bucket, domainPct, streaks, recentGaps, missingDomains, trend } from '../coverage'
import { useData } from '../pages/insights/DataBehind'
import { dayLabel } from '../time'
import { Bar, Card, Fold, Segmented, Skeleton, Stat } from '../ui'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const SHADE = [
  'var(--tn-surface-2)', 'color-mix(in srgb, var(--tn-orange) 45%, transparent)',
  'color-mix(in srgb, var(--tn-green) 35%, transparent)', 'color-mix(in srgb, var(--tn-green) 75%, transparent)',
]
const SHADE_LABEL = ['No data', '1 or 2 areas', '3 or 4 areas', 'All 5']
const HEALTH_REASON = { not_closed: 'window still open', unresolved_gap: 'unresolved gap' }
const RECENT = '90 days', ALL = 'All time'
const NAMES = { health: 'Health', location: 'Location', pi: 'Pi', spend: 'Spend', weather: 'Weather' }

const missing = (day) => missingDomains(day)
  .map((k) => (k === 'health' && HEALTH_REASON[day.health_reason] ? `health (${HEALTH_REASON[day.health_reason]})` : k))
  .join(', ')

const words = (day) => `${dayLabel(day.date)}: ${day.score} of 5 areas complete`
  + (day.score < 5 ? `, missing ${missing(day)}` : '')

/** The calendar cells, Monday first, with a heading where each month starts. */
function cells(days) {
  if (!days.length) return []
  const out = []
  let month = null
  days.forEach((day) => {
    const at = new Date(`${day.date}T00:00:00Z`)
    if (at.getUTCMonth() !== month) {
      month = at.getUTCMonth()
      out.push({ key: `m${day.date}`, month: `${MONTHS[month]} ${at.getUTCFullYear()}` })
      for (let i = 0; i < (at.getUTCDay() + 6) % 7; i++) out.push({ key: `${day.date}-${i}` })
    }
    out.push({ key: day.date, day })
  })
  return out
}

function Calendar({ days }) {
  const [range, setRange] = useState(RECENT)
  const [picked, setPicked] = useState(null)
  const shown = range === ALL ? days : days.slice(-90)
  return (
    <>
      <Segmented label="How far back" options={[RECENT, ALL]} value={range} onChange={setRange} />
      <p className="tn-foot" aria-live="polite">{picked ? words(picked) : 'Tap a day to see what it is missing.'}</p>
      <div className="tn-calendar tn-scroll">
        {DOW.map((d, i) => <span key={i}>{d}</span>)}
        {cells(shown).map((c) => (c.month ? <div key={c.key} className="tn-month">{c.month}</div>
          : !c.day ? <span key={c.key} />
            : (
              <button key={c.key} type="button" style={{ background: SHADE[bucket(c.day.score)] }} title={words(c.day)}
                aria-label={words(c.day)} aria-pressed={picked?.date === c.day.date} onClick={() => setPicked(c.day)}>
                {Number(c.day.date.slice(8))}
              </button>
            )))}
      </div>
      <div className="tn-legend">
        {SHADE.map((c, i) => <span key={i}><i style={{ background: c }} />{SHADE_LABEL[i]}</span>)}
      </div>
    </>
  )
}

export default function CoverageCard() {
  const { data, error } = useData('/api/ml/completeness-heatmap')
  const all = data?.days ?? []
  const full = all.filter((d) => d.score === 5).length
  const any = all.filter((d) => d.score > 0).length
  const { current, longest } = streaks(all)
  const month = all.length ? all[all.length - 1].date.slice(0, 7) : ''
  const thisMonth = all.filter((d) => d.date.startsWith(month) && d.score === 5).length
  const last30 = all.slice(-30)
  const gaps = recentGaps(all)

  return (
    <Card title="Data coverage">
      {error && <p className="tn-note tn-tone-red">{error}</p>}
      {!data && !error && <Skeleton />}
      {data && !all.length && <p className="tn-note">No daily summary rows yet.</p>}
      {all.length > 0 && (
        <>
          <p className="tn-foot">{full} fully complete {full === 1 ? 'day' : 'days'} of {any} with any data.</p>
          <dl className="tn-facts">
            <div><dt>Current streak</dt><dd>{current} full {current === 1 ? 'day' : 'days'}</dd></div>
            <div><dt>Longest streak</dt><dd>{longest} full days</dd></div>
            <div><dt>This month</dt><dd>{thisMonth} full days</dd></div>
          </dl>
          <h3 className="tn-sub">By area, last 30 days and all time</h3>
          <div className="tn-bars">
            {DOMAINS.map((k) => {
              const recent = domainPct(last30, k)
              return (
                <div key={k}>
                  <Bar label={NAMES[k]} value={`${recent}% · ${domainPct(all, k)}%`} share={recent / 100}
                    tone={recent >= 90 ? 'green' : recent >= 60 ? 'orange' : 'red'} />
                  <div className="tn-ticks" role="img" aria-label={`${NAMES[k]}, day by day over the last 30 days`}>
                    {trend(all, k).map((on, i) => <span key={i} className={on ? 'tn-tick-on' : undefined} />)}
                  </div>
                </div>
              )
            })}
          </div>
          <h3 className="tn-sub">Recent incomplete days</h3>
          {gaps.length === 0 ? <p className="tn-foot">None. Every recent day is complete.</p> : (
            <dl className="tn-facts">
              {gaps.map((g) => <div key={g.date}><dt>{dayLabel(g.date)}</dt><dd>missing {missing(g)}</dd></div>)}
            </dl>
          )}
          <Fold label="Day by day calendar"><Calendar days={all} /></Fold>
        </>
      )}
    </Card>
  )
}
