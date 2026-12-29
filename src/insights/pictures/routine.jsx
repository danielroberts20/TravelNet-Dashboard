// Routine and surprise (L08): how surprising each finished day was, and the chance of being away hour by hour.
import { pct } from '../../noveltyCard'
import { barHeight, basisText, hourLabel, hourTitle, surpriseTitle } from '../../routineCard'
import { dayLabel } from '../../time'
import { Fold } from '../../ui'
import { DayStrip } from '../common'

function Hours({ date, hours, basis }) {
  return (
    <>
      <h3 className="tn-sub">Chance of being away from base, {dayLabel(date)}</h3>
      <div className="tn-strip">
        {hours.map((h) => (
          <div key={h.hour} title={hourTitle(h)} role="img" aria-label={hourTitle(h)}>
            <span style={{ height: `${h.chance * 100}%` }} />
            {h.simple != null && <i style={{ bottom: `${h.simple * 100}%` }} />}
          </div>
        ))}
      </div>
      {hours.length > 0 && (
        <div className="tn-ends"><span>{hourLabel(hours[0].hour)}</span><span>{hourLabel(hours[hours.length - 1].hour)}</span></div>
      )}
      <p className="tn-foot">{basisText(basis)} The line on each bar is the simple rule: the last 14 days at that hour.</p>
    </>
  )
}

export default function Routine({ data }) {
  if (!data.date) return null
  const surprise = data.days.length > 0
  return (
    <>
      {surprise ? (
        <>
          <DayStrip
            days={data.days} name="How surprising each day was" has={(d) => d.rank != null} shaded={(d) => d.rank == null}
            words={(d) => surpriseTitle(d, dayLabel(d.date))}
            draw={(d) => d.rank != null && <span style={{ height: `${barHeight(d) * 100}%` }} />}
          />
          <p className="tn-foot">
            Taller is more surprising than other recent days of the same phase. Shaded days have too little before them
            to rank.
          </p>
        </>
      ) : <Hours date={data.date} hours={data.hours} basis={data.basis} />}
      <Fold label={surprise ? 'Hour by hour and routine strength' : 'Routine strength'}>
        {surprise && <Hours date={data.date} hours={data.hours} basis={data.basis} />}
        <h3 className="tn-sub">Routine strength</h3>
        {data.strength == null
          ? <p className="tn-foot">Waiting for a finished day.</p>
          : <p>{pct(data.strength)} <span className="tn-foot">average chance given to what you did, last 14 scored days</span></p>}
      </Fold>
    </>
  )
}
