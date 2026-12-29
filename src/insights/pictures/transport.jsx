// Transport mode (L11): the journeys answered, and how well each type is told apart.
import { dayLabel } from '../../time'
import { Bar } from '../../ui'

const MODES = {
  walk: 'Walk', run: 'Run', cycle: 'Cycle', car: 'Car or taxi', bus: 'Bus', train: 'Train, tram or tube',
  boat: 'Boat or ferry', road: 'Other vehicle', flight: 'Flight',
}
const name = (key) => MODES[key] || key
const share = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`)

export default function Transport({ data }) {
  if (!data.answers.length) return null
  const most = Math.max(...data.answers.map((a) => a.n))
  return (
    <div className="tn-bars">
      <p className="tn-foot">Your answers so far</p>
      {data.answers.map((a) => <Bar key={a.mode} label={name(a.mode)} value={a.n} share={a.n / most} tone="teal" />)}
    </div>
  )
}

export function Sure({ data }) {
  const { scores } = data
  if (!scores) return null
  return (
    <>
      <div className="tn-table-wrap">
        <table className="tn-table">
          <thead><tr><th>Type</th><th>Journeys scored</th><th>Model</th><th>Speed rules</th></tr></thead>
          <tbody>
            {scores.types.map((t) => (
              <tr key={t.mode}><td>{name(t.mode)}</td><td>{t.n}</td><td>{share(t.model)}</td><td>{share(t.simple)}</td></tr>
            ))}
            <tr><td>All types, equal weight</td><td /><td>{share(scores.model)}</td><td>{share(scores.simple)}</td></tr>
          </tbody>
        </table>
      </div>
      <p className="tn-foot">
        Trained {dayLabel(scores.trained_on)} and scored on your answers, each week using only earlier ones. Higher is
        better. {scores.serving ? '' : 'It did not beat the speed rules, so they still decide.'}
      </p>
    </>
  )
}
