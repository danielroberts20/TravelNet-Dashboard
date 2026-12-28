import { useEffect, useState } from 'react'
import { apiJson } from '../../../api'
import { OTHER, colourKeys, colourOf, groupName, positions, sureness, valueText } from '../../../embeddingsCard'
import { MODE_BADGE } from '../../../mlModels'
import { dayLabel } from '../../../time'
import { Card } from '../../Card'

const dim = { color: 'var(--text-dim)', fontSize: 12 }
const heading = { ...dim, fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '18px 0 6px' }
const plain = { background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }
const METHODS = { pca: 'PCA', autoencoder: 'Autoencoder' }
const WIDTH = 600, HEIGHT = 340
const field = { width: 'auto', background: 'var(--surface)', color: 'var(--text-hi)', border: '1px solid var(--border2)', borderRadius: 4, padding: '4px 8px', font: 'inherit', colorScheme: 'dark' }

const Dot = ({ colour }) => <span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: colour, marginRight: 6 }} />

function DayMap({ days, keys, by, picked, similar, highlight, onPick }) {
  const at = positions(days, WIDTH, HEIGHT)
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label="A map of days: days that are alike sit together"
         style={{ width: '100%', display: 'block', border: '1px solid var(--border2)', borderRadius: 'var(--radius)' }}>
      {similar && at.has(similar) && (
        <line x1={at.get(picked)[0]} y1={at.get(picked)[1]} x2={at.get(similar)[0]} y2={at.get(similar)[1]}
              stroke="var(--text-hi)" strokeOpacity={0.5} strokeDasharray="4 3" />
      )}
      {days.map((d) => {
        const [x, y] = at.get(d.date)
        const marked = d.date === picked || d.date === similar
        const faded = highlight != null && d.group !== highlight
        const label = `${dayLabel(d.date)}: ${groupName(d.group)}${d.country ? `, ${d.country.toUpperCase()}` : ''}`
        return (
          <g key={d.date} onClick={() => onPick(d.date)} style={{ cursor: 'pointer' }}>
            <circle cx={x} cy={y} r={9} fill="transparent" />
            <circle cx={x} cy={y} r={marked ? 6 : 4} fill={colourOf(keys, d[by])} fillOpacity={faded ? 0.15 : 0.9}
                    stroke={marked ? 'var(--text-hi)' : 'var(--surface)'} strokeWidth={marked ? 2 : 1} />
            <title>{label}</title>
          </g>
        )
      })}
    </svg>
  )
}

function Comparison({ comparison }) {
  const rows = [['pca', comparison.pca], ['autoencoder', comparison.autoencoder]]
  const number = (v) => (v == null ? '—' : String(Math.round(v * 100) / 100))
  return (
    <>
      <div style={heading}>The two methods, trained {dayLabel(comparison.trained_on)}</div>
      <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', fontSize: 12, textAlign: 'right' }}>
        <thead><tr><th style={{ textAlign: 'left' }}>Method</th><th>Rebuild error</th><th>Steadiness</th><th>Groups</th><th>Days grouped</th></tr></thead>
        <tbody>
          {rows.map(([key, s]) => (
            <tr key={key}>
              <td style={{ textAlign: 'left' }}>{METHODS[key]}{comparison.method === key && ' (in use)'}</td>
              <td>{number(s?.rebuild_error)}</td><td>{number(s?.steadiness)}</td><td>{s?.groups ?? '—'}</td>
              <td>{s ? `${Math.round(s.grouped_share * 100)}%` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <div style={{ ...dim, marginTop: 6 }}>
        Rebuild error on days held back from training: lower is better. Steadiness is how much the groups stay the same
        with a fifth of the days left out, over the days with a clear group: 1 is unchanged. The autoencoder is used only
        if it wins both.
      </div>
    </>
  )
}

/** The day types model: a map of days, the kinds of day it found and each day's most similar one. */
export default function EmbeddingsCard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState('')
  const [by, setBy] = useState('group')
  const [highlight, setHighlight] = useState(null)

  useEffect(() => {
    apiJson('/api/location/ml/embeddings')
      .then((d) => { if (d.error) throw new Error(d.error); setData(d) })
      .catch((e) => setError(e.message))
  }, [])

  const status = data?.status
  const days = data?.days || []
  const day = days.find((d) => d.date === picked) || days[days.length - 1]
  const groupKeys = colourKeys(days, 'group')
  const keys = by === 'group' ? groupKeys : colourKeys(days, 'country')
  const rest = days.some((d) => d[by] != null && !keys.includes(d[by]))

  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>Day types</div>
        {status && <span className={`badge ${MODE_BADGE[status.mode] || 'badge-dim'}`}>{status.mode}</span>}
      </div>
      {error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Could not load: {error}</div>}
      {!error && !data && <div style={{ ...dim, marginTop: 10 }}>Loading…</div>}
      {status?.last_error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Last run failed: {status.last_error}</div>}
      {data && <div style={{ ...dim, marginTop: 8 }}>{status?.reason || 'This model has not run yet.'}</div>}
      {day && (
        <>
          <div style={{ ...dim, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', margin: '12px 0 6px' }}>
            <label>
              Colour by{' '}
              <select style={field} value={by} onChange={(e) => { setBy(e.target.value); setHighlight(null) }}>
                <option value="group">group</option>
                <option value="country">country</option>
              </select>
            </label>
            {keys.map((k) => <span key={k}><Dot colour={colourOf(keys, k)} />{by === 'group' ? groupName(k) : k.toUpperCase()}</span>)}
            {(rest || days.some((d) => d[by] == null)) && <span><Dot colour={OTHER} />{by === 'group' ? (rest ? 'Other groups and no clear group' : 'No clear group') : 'Other'}</span>}
          </div>
          <DayMap days={days} keys={keys} by={by} picked={day.date} similar={day.similar?.date} highlight={highlight} onPick={setPicked} />

          <div style={heading}>One day</div>
          <label style={dim}>
            <input type="date" style={field} value={day.date} min={days[0].date} max={days[days.length - 1].date}
                   onChange={(e) => setPicked(e.target.value)} aria-label="Day to look at" />
          </label>
          <div style={{ fontSize: 13, marginTop: 6 }}>
            {dayLabel(day.date)}: {groupName(day.group)}{sureness(day)}.
            {day.similar && (
              <> Most like <button type="button" style={{ ...plain, color: 'var(--accent)' }} onClick={() => setPicked(day.similar.date)}>{dayLabel(day.similar.date)}</button>
                {day.similar.matches.length ? ':' : ', an ordinary day much like this one.'}</>
            )}
          </div>
          {day.similar?.matches.length > 0 && (
            <ul style={{ ...dim, margin: '4px 0 0', paddingLeft: 18 }}>
              {day.similar.matches.map((m) => (
                <li key={m.key}>{m.label}: {valueText(m.key, m.this, true)} and {valueText(m.key, m.that, true)}</li>
              ))}
            </ul>
          )}

          <div style={heading}>What sets each group apart</div>
          {data.groups.map((g) => (
            <div key={g.group} style={{ marginBottom: 8 }}>
              <button type="button" style={{ ...plain, fontSize: 13 }} aria-pressed={highlight === g.group}
                      onClick={() => setHighlight(highlight === g.group ? null : g.group)}>
                <Dot colour={colourOf(groupKeys, g.group)} />{groupName(g.group)}, {g.days} days{highlight === g.group && ' (shown on the map)'}
              </button>
              <div style={dim}>
                {g.stands_out.length
                  ? g.stands_out.map((s) => `${s.label} ${valueText(s.key, s.group)} (all days ${valueText(s.key, s.usual)})`).join(' · ')
                  : 'Nothing stands out.'}
                {g.missing_share > 0.25 && ` · ${Math.round(g.missing_share * 100)}% of measures missing`}
              </div>
            </div>
          ))}

          {data.comparison && <Comparison comparison={data.comparison} />}

          <details style={{ marginTop: 16 }}>
            <summary style={{ ...dim, cursor: 'pointer' }}>As a table</summary>
            <table style={{ width: '100%', fontSize: 12, marginTop: 8, textAlign: 'left' }}>
              <thead><tr><th>Day</th><th>Country</th><th>Group</th><th>How sure</th><th>Most like</th></tr></thead>
              <tbody>
                {[...days].reverse().map((d) => (
                  <tr key={d.date}>
                    <td>{dayLabel(d.date)}</td><td>{d.country?.toUpperCase() || '—'}</td><td>{groupName(d.group)}</td><td>{d.sure == null ? '—' : `${Math.round(d.sure * 100)}%`}</td>
                    <td>{d.similar ? dayLabel(d.similar.date) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </Card>
  )
}
