// Movement novelty (L04): how much of each day was new ground.
import { Link } from 'react-router-dom'
import { SPLIT, barTitle, pct, stretchName } from '../../noveltyCard'
import { dayLabel } from '../../time'
import { Fold } from '../../ui'
import { DayStrip, Stacked } from '../common'

export default function Novelty({ data }) {
  const { latest, days, stretches } = data
  if (!latest) return null
  const warm = days.some((d) => d.warmup)
  return (
    <>
      <DayStrip
        days={days} name={`New ground, last ${days.length} days`} has={(d) => d.new != null} shaded={(d) => d.warmup}
        words={(d) => barTitle(d, dayLabel(d.date))}
        draw={(d) => (
          <>
            {d.new != null && <span style={{ height: `${d.new * 100}%` }} />}
            {d.simple != null && <i style={{ bottom: `${d.simple * 100}%` }} />}
          </>
        )}
      />
      <p className="tn-foot">
        New ground over the last {days.length} days. The line on each bar is the simple method, which ignores
        neighbouring squares.{warm && ' Shaded days are warm-up.'}
      </p>
      <Fold label="The latest day, ground covered and best days">
        <h3 className="tn-sub">{dayLabel(latest.date)}</h3>
        <Stacked label="How the latest day splits"
          parts={SPLIT.map((s) => ({ key: s.key, share: latest[s.key] || 0, colour: s.colour }))} />
        <dl className="tn-facts">
          {SPLIT.map((s) => <div key={s.key}><dt>{s.label} ({s.hint})</dt><dd>{pct(latest[s.key])}</dd></div>)}
        </dl>
        <h3 className="tn-sub">Ground covered</h3>
        <p>{data.total_cells.toLocaleString()} squares of about 100 m</p>
        <p className="tn-foot">
          Warm-up {warm ? 'runs' : 'ran'} to {dayLabel(data.warmup_until)}: tracking had just begun, so most places
          read as new.
        </p>
        {stretches.length > 0 && <h3 className="tn-sub">Most exploratory days</h3>}
        {stretches.map((s) => (
          <div key={s.start}>
            <p className="tn-foot">{stretchName(s)}, {dayLabel(s.start)} to {dayLabel(s.end)}</p>
            <div className="tn-actions">
              {s.days.map((d) => (
                <Link key={d.date} className="tn-btn tn-btn-tinted" to={`/location/now?date=${d.date}`}>
                  {dayLabel(d.date)} · {pct(d.new)}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </Fold>
    </>
  )
}
