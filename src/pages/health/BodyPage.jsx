import { useState } from 'react'
import { Time } from '../../components/Time'
import { useTime } from '../../contexts/TimeContext'
import { usePolling } from '../../hooks/usePolling'
import { minutesLabel } from '../../hubStatus'
import { Button, Card, DayChart, Pill, Row } from '../../ui'
import HealthScreen from './HealthScreen'

const SHOWN = 8

// The first few rows, with the rest one tap away.
function List({ items, empty, children }) {
  const [all, setAll] = useState(false)
  if (!items.length) return <p className="tn-foot">{empty}</p>
  return (
    <>
      <div className="tn-rows tn-wrap">{(all ? items : items.slice(0, SHOWN)).map(children)}</div>
      {items.length > SHOWN && <Button kind="plain" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${items.length}`}</Button>}
    </>
  )
}

/** Workouts (30-day totals by type and the recent list) and mood entries with their trend. */
export default function BodyPage() {
  const { data, error } = usePolling('/api/v1/health/body', 120000)
  const { day } = useTime()
  const entries = data?.mood.entries || []
  // Oldest on the left. One place for each entry, on a scale that always runs the whole way from -1 to 1.
  const points = [...entries].reverse().map((m) => ({ day: m.id, values: [m.valence + 1], text: `${day(m.at)}: ${m.feeling}, ${m.score}` }))

  return (
    <HealthScreen data={data} error={error}>
      {data && (
        <div className="tn-grid">
          <Card title="Last 30 days by type">
            <List items={data.types} empty="No workouts in this period.">
              {(t) => (
                <Row key={t.name} title={t.name} sub={`${t.count} workout${t.count === 1 ? '' : 's'}`}
                  value={`${minutesLabel(t.minutes)}${t.km ? ` · ${t.km} km` : ''}`} />
              )}
            </List>
          </Card>
          <Card title="Mood">
            <p>{data.mood.sentence}</p>
            {points.length > 1 && (
              <>
                <DayChart kind="bars" series={[{ key: 'mood', tone: 'indigo' }]} points={points} label="Mood by entry, oldest first" />
                <div className="tn-ends"><span>Oldest</span><span>Taller is more pleasant</span><span>Latest</span></div>
              </>
            )}
          </Card>
          <Card title="Recent workouts">
            <List items={data.workouts} empty="No workouts recorded yet.">
              {(w) => (
                <Row key={w.id} title={`${w.name}${w.indoor ? ' · indoor' : ''}`} value={minutesLabel(w.minutes)}
                  sub={<>
                    <Time value={w.started_at} />
                    <span className="tn-cell-note">
                      {[w.km != null && `${w.km} km`, w.avg_hr != null && `${w.avg_hr} bpm average`, w.max_hr != null && `${w.max_hr} max`].filter(Boolean).join(' · ')}
                    </span>
                  </>} />
              )}
            </List>
          </Card>
          <Card title="Mood entries">
            <List items={data.mood.entries} empty="No mood entries yet.">
              {(m) => (
                <Row key={m.id} title={m.feeling} value={<Pill tone={m.tone}>{m.score}</Pill>}
                  sub={<>
                    <Time value={m.at} /> · {m.kind}
                    {m.labels.length > 0 && <span className="tn-cell-note">{m.labels.join(', ')}</span>}
                  </>} />
              )}
            </List>
          </Card>
        </div>
      )}
    </HealthScreen>
  )
}
