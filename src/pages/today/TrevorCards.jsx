import { dayLabel, withWeekdays } from '../../time'
import { Card, Fold, Pill, Row } from '../../ui'

/** Trevor's morning brief: the headline, one highlight, and the rest folded away. */
export function BriefCard({ brief, note }) {
  if (!brief) return note ? <Card tone="trevor" title="Trevor’s brief"><p className="tn-foot">{note}</p></Card> : null
  return (
    <Card tone="trevor" title="Trevor’s brief" aside={brief.paused && <Pill tone="orange">Paused</Pill>}>
      <p className="tn-headline">{withWeekdays(brief.headline)}</p>
      {brief.highlight && <p>{withWeekdays(brief.highlight)}</p>}
      <p className="tn-foot">{[brief.day && dayLabel(brief.day), brief.made_ago].filter(Boolean).join(' · ')}</p>
      {brief.items.length > 0 && (
        <Fold label={`Details (${brief.items.length})`}>
          <div className="tn-rows tn-wrap">
            {brief.items.map((i, n) => <Row key={n} icon={i.icon} tone={i.tone} title={withWeekdays(i.text)} />)}
          </div>
        </Fold>
      )}
    </Card>
  )
}

/** Trevor's notes on jobs that failed in the last two days. */
export function FailuresCard({ items }) {
  return (
    <Card tone="trevor" title="Recent failures, explained" aside={<Pill tone="orange">{items.length}</Pill>}>
      {items.map((i) => (
        <Fold key={i.id} label={withWeekdays(i.title)}>
          <p>{withWeekdays(i.summary)}</p>
          {i.reasons.length > 0 && <ul className="tn-bullets">{i.reasons.map((r, n) => <li key={n}>{withWeekdays(r)}</li>)}</ul>}
          <p className="tn-foot">{i.ago}</p>
        </Fold>
      ))}
    </Card>
  )
}
