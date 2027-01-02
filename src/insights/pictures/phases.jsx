// Trip phases (L06): where the trip was settled, moving or in transit. A rule, not a model.
import { useState } from 'react'
import { PHASES, SHOWN, bar, purposeWords, runDates, runTitle, where } from '../../phasesCard'
import { dayLabel } from '../../time'
import { Button, Fold, Pill } from '../../ui'
import { Dot, Legend, Stacked } from '../common'

const colour = (phase) => PHASES[phase]?.colour || 'var(--tn-gray)'
const dates = (r) => runDates(r, dayLabel(r.first), dayLabel(r.last))

export default function Phases({ data }) {
  const [all, setAll] = useState(false)
  const { runs, baselines } = data
  if (!runs.length && !baselines.length) return null
  return (
    <>
      <Stacked label="The trip by phase, oldest first"
        parts={bar(runs).map((b) => ({ key: b.key, share: b.share, colour: colour(b.phase), title: `${runTitle(b.run)}, ${dates(b.run)}` }))} />
      <Legend items={Object.values(PHASES).map((p) => ({ label: p.label, colour: p.colour }))} />
      <Fold label="Timeline and baselines">
        {(all ? runs : runs.slice(0, SHOWN)).map((r) => (
          <div key={r.first} className="tn-item">
            <p><span className="tn-legend-dot"><Dot colour={colour(r.phase)} /></span>{runTitle(r)} {r.confirmed && <Pill>confirmed</Pill>}</p>
            <p className="tn-foot">
              {dates(r)}
              {r.name && ` · ${where(r)}`}
              {r.purpose && ` · ${purposeWords(r)}`}
              {r.phase === 'settled' && r.place && ` · based at ${r.place}`}
              {r.away_nights > 0 && ` · ${r.away_nights} night${r.away_nights === 1 ? '' : 's'} away`}
            </p>
          </div>
        ))}
        {runs.length > SHOWN && <Button kind="plain" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${runs.length}`}</Button>}
        {baselines.length > 0 && <h3 className="tn-sub">Baselines by phase</h3>}
        {baselines.map((b) => (
          <p key={`${b.country_code}|${b.phase}`} className="tn-foot">
            {where(b)}, {PHASES[b.phase]?.label.toLowerCase() || b.phase}: {b.days} day{b.days === 1 ? '' : 's'}
            {b.days < 21 && ' (blended with the country until 21)'}
          </p>
        ))}
      </Fold>
    </>
  )
}
