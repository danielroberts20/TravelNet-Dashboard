// The learned trip phase model (L12): the types of day it found, and how it compares with the rule.
import { dayLabel } from '../../time'
import { Fold, Pill } from '../../ui'
import { Dot, Stacked } from '../common'

const COLOURS = ['var(--tn-green)', 'var(--tn-orange)', 'var(--tn-blue)', 'var(--tn-red)', 'var(--tn-indigo)', 'var(--tn-gray)']
const percent = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`)
const days = (v) => (v == null ? '—' : `${v.toFixed(1)} days`)
const span = (r) => (r.first === r.last ? dayLabel(r.first) : `${dayLabel(r.first)} to ${dayLabel(r.last)}`)

const colourFor = (states, id) => {
  const i = states.findIndex((s) => s.state === id)
  return COLOURS[(i < 0 ? COLOURS.length - 1 : i) % COLOURS.length]
}

export default function LearnedPhases({ data }) {
  const { states } = data
  if (!states.length) return null
  const bars = [['Looking back, using every day', data.full], ['As it read at the time, using only the days before', data.past]]
  return (
    <>
      {bars.map(([label, runs]) => {
        const total = runs.reduce((n, r) => n + r.days, 0)
        return (
          <div key={label}>
            <p className="tn-foot">{label}</p>
            <Stacked label={label} parts={runs.map((r) => ({
              key: r.first, share: r.days / total, colour: colourFor(states, r.state),
              title: `${states.find((s) => s.state === r.state)?.name || 'Unnamed'}, ${span(r)}`,
            }))} />
          </div>
        )
      })}
      <Fold label="The types of day">
        {states.map((s) => (
          <div key={s.state} className="tn-item">
            <p><span className="tn-legend-dot"><Dot colour={colourFor(states, s.state)} /></span>{s.name} {!s.named && <Pill>suggested name</Pill>}</p>
            <p className="tn-foot">
              {s.days} day{s.days === 1 ? '' : 's'} · counts as {s.phase}
              {s.averages.hours_away != null && ` · ${s.averages.hours_away.toFixed(1)} hours away from base`}
              {s.averages.base_changed != null && ` · base changes on ${percent(s.averages.base_changed)} of days`}
            </p>
          </div>
        ))}
      </Fold>
    </>
  )
}

export function Sure({ data }) {
  const { scores } = data
  if (!scores) return null
  return (
    <>
      <h3 className="tn-sub">Against the rule, on stretches you confirmed</h3>
      <table className="tn-table">
        <thead><tr><th /><th>Model</th><th>Rule</th></tr></thead>
        <tbody>
          {[['Days read right', 'phase_agreement', percent], ['Days to spot a change', 'delay_days', days],
            ['Stretches never spotted', 'missed', (v) => v ?? '—']].map(([label, key, show]) => (
            <tr key={key}><td>{label}</td><td>{show(scores.model[key])}</td><td>{show(scores.rule[key])}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="tn-foot">
        Both read each day from the days before it. Judged on {scores.model.days ?? 0} days and
        {' '}{scores.model.stretches ?? 0} stretch starts, trained {dayLabel(scores.trained_on)}.
      </p>
    </>
  )
}
