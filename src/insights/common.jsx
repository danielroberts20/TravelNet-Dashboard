// Small parts the model pictures share.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../ui'

export const Dot = ({ colour }) => <i aria-hidden="true" style={{ background: colour }} />

export const Legend = ({ items }) => (
  <div className="tn-legend">
    {items.map((i) => <span key={i.label}><Dot colour={i.colour} />{i.label}</span>)}
  </div>
)

/** One bar made of shares: [{ key, share (0 to 1), colour, title }]. */
export const Stacked = ({ parts, label }) => (
  <div className="tn-stacked" role="img" aria-label={label}>
    {parts.map((p) => <span key={p.key} title={p.title} style={{ width: `${p.share * 100}%`, background: p.colour }} />)}
  </div>
)

/**
 * A column a day, oldest first. Tapping a column, or Earlier and Later, picks the day: its words show under the
 * strip with a link to its map.
 */
export function DayStrip({ days, name, words, draw, shaded, has }) {
  const [at, setAt] = useState(null)
  let last = days.length - 1
  while (last > 0 && !has(days[last])) last -= 1
  const picked = Math.min(at ?? last, days.length - 1)
  const day = days[picked]
  return (
    <>
      <div className="tn-strip" role="group" aria-label={name}>
        {days.map((d, n) => (
          <button key={d.date} type="button" className={shaded?.(d) ? 'tn-shaded' : undefined} aria-pressed={n === picked}
            aria-label={words(d)} title={words(d)} onClick={() => setAt(n)}>{draw(d)}</button>
        ))}
      </div>
      <p className="tn-foot" aria-live="polite">{words(day)}</p>
      <div className="tn-toolbar tn-stepper">
        <Button kind="tinted" disabled={picked === 0} onClick={() => setAt(picked - 1)}>‹ Earlier</Button>
        <Button kind="tinted" disabled={picked === days.length - 1} onClick={() => setAt(picked + 1)}>Later ›</Button>
        <Link className="tn-btn tn-btn-plain" to={`/location/now?date=${day.date}`}>Open the map</Link>
      </div>
    </>
  )
}
