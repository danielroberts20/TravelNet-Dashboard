import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../../api'
import { MODE_BADGE } from '../../../mlModels'
import { SPLIT, barTitle, pct, stretchName } from '../../../noveltyCard'
import { dayLabel } from '../../../time'
import { Card } from '../../Card'

const dim = { color: 'var(--text-dim)', fontSize: 12 }
const heading = { ...dim, fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '18px 0 8px' }
const BAR_HEIGHT = 80
const mapLink = (date) => `/location/live?date=${date}`

function Split({ latest }) {
  return (
    <>
      <div style={heading}>{dayLabel(latest.date)}</div>
      <div style={{ fontSize: 26, color: 'var(--text-hi)', marginBottom: 8 }}>{pct(latest.new)} new ground</div>
      <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: 'var(--border)' }}>
        {SPLIT.map((s) => <div key={s.key} style={{ width: `${(latest[s.key] || 0) * 100}%`, background: s.colour }} />)}
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
        {SPLIT.map((s) => (
          <span key={s.key} style={dim}>
            <span aria-hidden style={{ color: s.colour }}>● </span>{s.label} {pct(latest[s.key])} ({s.hint})
          </span>
        ))}
      </div>
    </>
  )
}

function Strip({ days }) {
  return (
    <>
      <div style={heading}>New ground, last {days.length} days</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: BAR_HEIGHT }}>
        {days.map((d) => (
          <Link key={d.date} to={mapLink(d.date)} title={barTitle(d, dayLabel(d.date))} aria-label={barTitle(d, dayLabel(d.date))}
                style={{ flex: 1, height: '100%', position: 'relative', background: d.warmup ? 'var(--border)' : 'transparent', borderBottom: '1px solid var(--border2)' }}>
            {d.new != null && <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${d.new * 100}%`, background: 'var(--accent)' }} />}
            {d.simple != null && <span style={{ position: 'absolute', left: 0, right: 0, bottom: `${d.simple * 100}%`, height: 2, background: 'var(--text-hi)' }} />}
          </Link>
        ))}
      </div>
      <div style={{ ...dim, marginTop: 6 }}>
        Bars are the share of new ground. The line on each is the simple method, which ignores neighbouring squares.
        {days.some((d) => d.warmup) && ' Shaded days are warm-up.'}
      </div>
    </>
  )
}

/** Movement novelty: how much of each day was new ground. */
export default function NoveltyCard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    apiJson('/api/location/ml/novelty')
      .then((d) => { if (d.error) throw new Error(d.error); setData(d) })
      .catch((e) => setError(e.message))
  }, [])

  const status = data?.status
  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>Movement novelty</div>
        {status && <span className={`badge ${MODE_BADGE[status.mode] || 'badge-dim'}`}>{status.mode}</span>}
        <span style={dim}>Not scored: it is a count, with nothing to predict.</span>
      </div>
      {error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Could not load: {error}</div>}
      {!error && !data && <div style={{ ...dim, marginTop: 10 }}>Loading…</div>}
      {status?.last_error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Last run failed: {status.last_error}</div>}
      {data && !data.latest && <div style={{ ...dim, marginTop: 10 }}>{status?.reason || 'This model has not run yet.'}</div>}
      {data?.latest && (
        <>
          <Split latest={data.latest} />
          <Strip days={data.days} />
          <div style={heading}>Ground covered</div>
          <div>{data.total_cells.toLocaleString()} squares of about 100 m</div>
          <div style={dim}>Warm-up {data.days.some((d) => d.warmup) ? 'runs' : 'ran'} to {dayLabel(data.warmup_until)}: tracking had just begun, so most places read as new.</div>
          {data.stretches.length > 0 && <div style={heading}>Most exploratory days</div>}
          {data.stretches.map((s) => (
            <div key={s.start} style={{ marginBottom: 10 }}>
              <div style={dim}>{stretchName(s)}, {dayLabel(s.start)} to {dayLabel(s.end)}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                {s.days.map((d) => (
                  <Link key={d.date} className="btn btn-ghost btn-sm" to={mapLink(d.date)}>{dayLabel(d.date)} · {pct(d.new)}</Link>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </Card>
  )
}
