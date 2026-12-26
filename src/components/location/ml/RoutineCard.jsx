import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiJson } from '../../../api'
import { MODE_BADGE, scoreLabel } from '../../../mlModels'
import { pct } from '../../../noveltyCard'
import { barHeight, basisText, hourLabel, hourTitle, surpriseTitle } from '../../../routineCard'
import { dayLabel } from '../../../time'
import { Card } from '../../Card'

const dim = { color: 'var(--text-dim)', fontSize: 12 }
const heading = { ...dim, fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '18px 0 8px' }
const row = { display: 'flex', alignItems: 'flex-end', gap: 2, height: 80 }
const column = { flex: 1, height: '100%', position: 'relative', borderBottom: '1px solid var(--border2)' }
const bar = (height) => ({ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${height * 100}%`, background: 'var(--accent)' })

function Hours({ date, hours, basis }) {
  return (
    <>
      <div style={heading}>Chance of being away from base, {dayLabel(date)}</div>
      <div style={row}>
        {hours.map((h) => (
          <div key={h.hour} title={hourTitle(h)} aria-label={hourTitle(h)} style={column}>
            <span style={bar(h.chance)} />
            {h.simple != null && <span style={{ position: 'absolute', left: 0, right: 0, bottom: `${h.simple * 100}%`, height: 2, background: 'var(--text-hi)' }} />}
          </div>
        ))}
      </div>
      <div style={{ ...dim, display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
        <span>{hourLabel(hours[0].hour)}</span><span>{hourLabel(hours[hours.length - 1].hour)}</span>
      </div>
      <div style={{ ...dim, marginTop: 4 }}>{basisText(basis)} The line on each bar is the simple rule: the last 14 days at that hour.</div>
    </>
  )
}

function Surprise({ days }) {
  return (
    <>
      <div style={heading}>How surprising each day was</div>
      <div style={row}>
        {days.map((d) => (
          <Link key={d.date} to={`/location/live?date=${d.date}`} title={surpriseTitle(d, dayLabel(d.date))} aria-label={surpriseTitle(d, dayLabel(d.date))}
                style={{ ...column, background: d.rank == null ? 'var(--border)' : 'transparent' }}>
            {d.rank != null && <span style={bar(barHeight(d))} />}
          </Link>
        ))}
      </div>
      <div style={{ ...dim, marginTop: 6 }}>
        Taller is more surprising than other recent days of the same phase. Shaded days have too little before them to rank.
      </div>
    </>
  )
}

/** The routine model: the chance of being away hour by hour, and how surprising finished days were. */
export default function RoutineCard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    apiJson('/api/location/ml/routine')
      .then((d) => { if (d.error) throw new Error(d.error); setData(d) })
      .catch((e) => setError(e.message))
  }, [])

  const status = data?.status
  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>Routine and surprise</div>
        {status && <span className={`badge ${MODE_BADGE[status.mode] || 'badge-dim'}`}>{status.mode}</span>}
        {status && <span style={dim}>{scoreLabel({ ...status, built: true })}, lower is better</span>}
      </div>
      {error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Could not load: {error}</div>}
      {!error && !data && <div style={{ ...dim, marginTop: 10 }}>Loading…</div>}
      {status?.last_error && <div style={{ color: 'var(--red)', marginTop: 10 }}>Last run failed: {status.last_error}</div>}
      {data && !data.date && <div style={{ ...dim, marginTop: 10 }}>{status?.reason || 'This model has not run yet.'}</div>}
      {data?.date && (
        <>
          <Hours date={data.date} hours={data.hours} basis={data.basis} />
          {data.days.length > 0 && <Surprise days={data.days} />}
          <div style={heading}>Routine strength</div>
          {data.strength == null
            ? <div style={dim}>Waiting for a finished day.</div>
            : <div>{pct(data.strength)} <span style={dim}>average chance given to what you did, last 14 scored days</span></div>}
        </>
      )}
    </Card>
  )
}
