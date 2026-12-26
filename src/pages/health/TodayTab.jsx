import { Card } from '../../components/Card'
import { StatTile } from '../../components/StatTile'
import { hoursLabel, SLEEP_ISSUES } from '../../hubStatus'
import { useTime } from '../../contexts/TimeContext'

const STAGES = [['Deep', 'var(--accent)'], ['REM', 'var(--blue, #3d8ef0)'], ['Core', 'var(--text-dim)']]

/** Steps, heart rate and last night's sleep for the current day in the trip's time zone. */
export default function TodayTab({ summary }) {
  const { day, range } = useTime()
  if (!summary) return <div className="dim">Loading…</div>
  const { today: t, workouts: w, mood } = summary
  const hr = t.heart_rate
  const sleep = t.sleep
  const total = sleep ? Object.values(sleep.stages).reduce((a, b) => a + b, 0) || 1 : 1

  return (
    <div>
      <div className="grid grid-4" style={{ marginBottom: 20 }}>
        <StatTile label="Steps today" value={t.steps.toLocaleString()} sub={`${t.steps_avg_7d.toLocaleString()} a day over the last 7`} />
        <StatTile label="Heart rate today" value={hr ? `${hr.avg} bpm` : '—'} sub={hr ? `${hr.lo} to ${hr.hi}` : 'no samples yet'} />
        <StatTile label="Resting heart rate" value={t.resting_hr ? `${Math.round(t.resting_hr.value)} bpm` : '—'}
                  sub={t.resting_hr ? `latest ${day(t.resting_hr.timestamp)}` : ''} />
        <StatTile label="Workouts, 7 days" value={String(w.week_count)} sub={w.week_count ? `${w.week_minutes} min in total` : 'none yet'} />
      </div>

      <Card title="Last night">
        {!sleep && <span className="dim">No sleep recorded yet.</span>}
        {sleep && (
          <>
            <div style={{ fontSize: 24, fontFamily: 'var(--mono)', color: 'var(--text-hi)' }}>{hoursLabel(sleep.hours)}</div>
            <div className="dim" style={{ fontSize: 12, marginBottom: 12 }}>
              {range(sleep.started, sleep.ended)}, not counting time awake
            </div>
            {sleep.issue && (
              <div className="dim" style={{ fontSize: 12, marginBottom: 12 }}>
                {SLEEP_ISSUES[sleep.issue]}: this is only the part that was recorded, and it is left out of averages.
              </div>
            )}
            <div style={{ display: 'flex', height: 14, borderRadius: 4, overflow: 'hidden', background: 'var(--surface)' }}>
              {STAGES.map(([name, colour]) => sleep.stages[name] ? (
                <div key={name} title={`${name}: ${hoursLabel(sleep.stages[name])}`}
                     style={{ width: `${(sleep.stages[name] / total) * 100}%`, background: colour }} />
              ) : null)}
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 8, fontSize: 12, flexWrap: 'wrap' }}>
              {STAGES.map(([name, colour]) => sleep.stages[name] ? (
                <span key={name}><span style={{ color: colour }}>■</span> {name} {hoursLabel(sleep.stages[name])}</span>
              ) : null)}
            </div>
          </>
        )}
      </Card>
      {mood.last && (
        <div className="dim" style={{ marginTop: 12, fontSize: 12 }}>Days follow your current time zone ({summary.timezone}).</div>
      )}
    </div>
  )
}
