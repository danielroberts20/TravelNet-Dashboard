// Day types (L15): a map of days, the kinds of day found and each day's most similar one.
import { useState } from 'react'
import { OTHER, colourKeys, colourOf, groupName, namesOf, positions, sureness, valueText } from '../../embeddingsCard'
import { dayLabel } from '../../time'
import { Button, Field, Fold, Segmented } from '../../ui'
import { Dot, Legend } from '../common'

const METHODS = { pca: 'PCA', autoencoder: 'Autoencoder' }
const BY = ['Group', 'Country']
const WIDTH = 360, HEIGHT = 300

function DayMap({ days, keys, by, names, picked, similar, highlight, onPick }) {
  const at = positions(days, WIDTH, HEIGHT)
  return (
    <svg className="tn-map" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label="A map of days: days that are alike sit together">
      {similar && at.has(similar) && (
        <line x1={at.get(picked)[0]} y1={at.get(picked)[1]} x2={at.get(similar)[0]} y2={at.get(similar)[1]}
          stroke="var(--tn-text)" strokeOpacity={0.5} strokeDasharray="4 3" />
      )}
      {days.map((d) => {
        const [x, y] = at.get(d.date)
        const marked = d.date === picked || d.date === similar
        const faded = highlight != null && d.group !== highlight
        return (
          <g key={d.date} onClick={() => onPick(d.date)} style={{ cursor: 'pointer' }}>
            <circle cx={x} cy={y} r={9} fill="transparent" />
            <circle cx={x} cy={y} r={marked ? 6 : 4} fill={colourOf(keys, d[by])} fillOpacity={faded ? 0.15 : 0.9}
              stroke={marked ? 'var(--tn-text)' : 'var(--tn-surface)'} strokeWidth={marked ? 2 : 1} />
            <title>{`${dayLabel(d.date)}: ${groupName(d.group, names)}${d.country ? `, ${d.country.toUpperCase()}` : ''}`}</title>
          </g>
        )
      })}
    </svg>
  )
}

export default function Embeddings({ data }) {
  const [picked, setPicked] = useState('')
  const [by, setBy] = useState('group')   // 'group' or 'country', the day's field
  const [highlight, setHighlight] = useState(null)
  const { days, groups } = data
  if (!days.length) return null
  const names = namesOf(groups)
  const day = days.find((d) => d.date === picked) || days[days.length - 1]
  const groupKeys = colourKeys(days, 'group')
  const keys = by === 'group' ? groupKeys : colourKeys(days, 'country')
  const rest = days.some((d) => d[by] != null && !keys.includes(d[by]))
  const legend = keys.map((k) => ({ label: by === 'group' ? groupName(k, names) : k.toUpperCase(), colour: colourOf(keys, k) }))
  if (rest || days.some((d) => d[by] == null)) {
    legend.push({ label: by === 'group' ? (rest ? 'Other groups and no clear group' : 'No clear group') : 'Other', colour: OTHER })
  }
  return (
    <>
      <Segmented label="Colour by" options={BY} value={BY.find((o) => o.toLowerCase() === by)}
        onChange={(v) => { setBy(v.toLowerCase()); setHighlight(null) }} />
      <DayMap days={days} keys={keys} by={by} names={names} picked={day.date} similar={day.similar?.date} highlight={highlight} onPick={setPicked} />
      <Legend items={legend} />

      <Field label="Day to look at" type="date" value={day.date} min={days[0].date} max={days[days.length - 1].date}
        onChange={(e) => setPicked(e.target.value)} />
      <p className="tn-note">
        {dayLabel(day.date)}: {groupName(day.group, names)}{sureness(day)}.
        {day.similar && ` Most like ${dayLabel(day.similar.date)}${day.similar.matches.length ? ':' : ', an ordinary day much like this one.'}`}
      </p>
      {day.similar?.matches.map((m) => (
        <p key={m.key} className="tn-foot">{m.label}: {valueText(m.key, m.this, true)} and {valueText(m.key, m.that, true)}</p>
      ))}
      {day.similar && <Button kind="plain" onClick={() => setPicked(day.similar.date)}>Look at {dayLabel(day.similar.date)}</Button>}

      <Fold label="What sets each group apart, and every day">
        {groups.map((g) => (
          <div key={g.group} className="tn-item">
            <Button kind="plain" aria-pressed={highlight === g.group} onClick={() => setHighlight(highlight === g.group ? null : g.group)}>
              <span className="tn-legend-dot"><Dot colour={colourOf(groupKeys, g.group)} /></span>
              {groupName(g.group, names)}, {g.days} days{highlight === g.group && ' (shown on the map)'}
            </Button>
            <p className="tn-foot">
              {g.stands_out.length
                ? g.stands_out.map((s) => `${s.label} ${valueText(s.key, s.group)} (all days ${valueText(s.key, s.usual)})`).join(' · ')
                : 'Nothing stands out.'}
              {g.missing_share > 0.25 && ` · ${Math.round(g.missing_share * 100)}% of measures missing`}
            </p>
          </div>
        ))}
        <h3 className="tn-sub">Every day</h3>
        <div className="tn-table-wrap tn-scroll">
          <table className="tn-table">
            <thead><tr><th>Day</th><th>Country</th><th>Group</th><th>How sure</th><th>Most like</th></tr></thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.date}>
                  <td>{dayLabel(d.date)}</td><td>{d.country?.toUpperCase() || '—'}</td><td>{groupName(d.group, names)}</td>
                  <td>{d.sure == null ? '—' : `${Math.round(d.sure * 100)}%`}</td>
                  <td>{d.similar ? dayLabel(d.similar.date) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Fold>
    </>
  )
}

export function Sure({ data }) {
  const { comparison } = data
  if (!comparison) return null
  const number = (v) => (v == null ? '—' : String(Math.round(v * 100) / 100))
  return (
    <>
      <h3 className="tn-sub">The two methods, trained {dayLabel(comparison.trained_on)}</h3>
      <div className="tn-table-wrap">
        <table className="tn-table">
          <thead><tr><th>Method</th><th>Rebuild error</th><th>Steadiness</th><th>Groups</th><th>Days grouped</th></tr></thead>
          <tbody>
            {[['pca', comparison.pca], ['autoencoder', comparison.autoencoder]].map(([key, s]) => (
              <tr key={key}>
                <td>{METHODS[key]}{comparison.method === key && ' (in use)'}</td>
                <td>{number(s?.rebuild_error)}</td><td>{number(s?.steadiness)}</td><td>{s?.groups ?? '—'}</td>
                <td>{s ? `${Math.round(s.grouped_share * 100)}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tn-foot">
        Rebuild error on days held back from training: lower is better. Steadiness is how much the groups stay the same
        with a fifth of the days left out, over the days with a clear group: 1 is unchanged. The autoencoder is used
        only if it wins both.
      </p>
    </>
  )
}
