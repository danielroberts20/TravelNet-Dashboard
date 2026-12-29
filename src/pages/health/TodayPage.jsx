import { Link } from 'react-router-dom'
import { useTime } from '../../contexts/TimeContext'
import { usePolling } from '../../hooks/usePolling'
import { minutesLabel } from '../../hubStatus'
import { dayLabel } from '../../time'
import { Card, Empty, Icon, Legend, Parts, Stat } from '../../ui'
import HealthScreen from './HealthScreen'

const STAGE_TONE = { Deep: 'indigo', REM: 'teal', Core: 'blue', Other: 'gray' }
const count = (n) => n.toLocaleString('en-GB')

function Sleep({ sleep }) {
  const { range } = useTime()
  if (!sleep) return <Card title="Last night"><Empty title="No sleep recorded">Sleep appears here once the watch has synced.</Empty></Card>
  const parts = sleep.stages.map((s) => ({ name: s.name, value: s.minutes, tone: STAGE_TONE[s.name] || 'gray' }))
  return (
    <Card tone="indigo" title={sleep.title}>
      <p className="tn-big">{minutesLabel(sleep.minutes)}</p>
      <p className="tn-foot">
        {sleep.title !== 'Last night' && sleep.night ? `${dayLabel(sleep.night)} · ` : ''}
        {sleep.started_at && sleep.ended_at ? `${range(sleep.started_at, sleep.ended_at)}, ` : ''}not counting time awake
      </p>
      <Parts parts={parts} label={parts.map((p) => `${p.name} ${minutesLabel(p.value)}`).join(', ')} />
      <Legend items={parts.map((p) => ({ label: `${p.name} ${minutesLabel(p.value)}`, tone: p.tone }))} />
      {sleep.note && <p className="tn-note tn-tone-orange">{sleep.note}</p>}
      {sleep.comparison && <p className="tn-note">{sleep.comparison}</p>}
      <Link className="tn-more-link" to="/health/trends">Sleep over time<Icon name="chevron" size={16} className="tn-chevron" /></Link>
    </Card>
  )
}

/** Last night first, then the day so far: steps, heart rate, resting heart rate and workouts. */
export default function TodayPage() {
  const { data, error } = usePolling('/api/v1/health/today', 30000)
  const heart = data?.heart_rate
  const resting = data?.resting_heart_rate
  const workouts = data?.workouts

  return (
    <HealthScreen data={data} error={error}>
      {data && (
        <>
          <Sleep sleep={data.sleep} />
          <div className="tn-stats">
            <Stat icon="walk" tone="teal" label="Steps today" value={data.steps == null ? '—' : count(data.steps)}
              note={[data.steps == null && 'Nothing recorded yet', data.steps_average && `7-day average ${count(data.steps_average)}`].filter(Boolean).join(' · ')} />
            <Stat icon="heart" tone="pink" label="Heart rate today" value={heart ? `${heart.avg} bpm` : '—'}
              note={heart ? `${heart.lo} to ${heart.hi}` : 'Nothing recorded yet'} />
            <Stat icon="heart" tone="indigo" label="Resting heart rate" value={resting ? `${resting.bpm} bpm` : '—'}
              note={resting ? `Latest ${dayLabel(resting.day)}` : 'Nothing recorded yet'} />
            <Stat icon="route" tone="green" label="Workouts, 7 days" value={String(workouts.week_count)}
              note={[workouts.week_count > 0 && `${workouts.week_minutes} min in total`, workouts.last && `Last: ${workouts.last.name}`].filter(Boolean).join(' · ') || 'None yet'} />
          </div>
          <p className="tn-foot">Days follow the trip&rsquo;s time zone ({data.timezone}).</p>
        </>
      )}
    </HealthScreen>
  )
}
