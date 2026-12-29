import { usePolling } from '../hooks/usePolling'
import { dayLabel, withWeekdays } from '../time'
import { Time } from '../components/Time'
import { Card, Row, Screen, Skeleton, StatusLine, STATUS_TONE } from '../ui'
import AreaCard from './today/AreaCard'
import { BriefCard, FailuresCard } from './today/TrevorCards'

const SEVERITY_WORD = { bad: 'Problem', warn: 'To check' }

/** What needs a look, worst first. An item's words and link come from the server. */
function Attention({ items, line }) {
  return (
    <Card title="Needs attention">
      {items.length > 0 && (
        <div className="tn-rows tn-wrap">
          {items.map((i) => {
            const asks = i.key.startsWith('review-')     // a question waiting, not something broken
            return (
              <Row key={i.key} icon={asks ? 'check' : 'alert'} tone={asks ? 'blue' : STATUS_TONE[i.severity]} to={i.link}
                title={<><span className="tn-visually-hidden">{asks ? 'To review' : SEVERITY_WORD[i.severity]}: </span>{withWeekdays(i.text)}</>} />
            )
          })}
        </div>
      )}
      {line && <StatusLine tone={STATUS_TONE[line.status]}>{line.text}</StatusLine>}
    </Card>
  )
}

const Loading = () => <Card><div className="tn-stack"><Skeleton width="40%" /><Skeleton /><Skeleton width="70%" /></div></Card>

/** What needs me, and how is today going? */
export default function Today() {
  const { data, error } = usePolling('/api/v1/today', 30000)
  const trevor = usePolling('/api/v1/today/brief', 300000)
  return (
    <Screen title="Today" subtitle={data ? dayLabel(data.date) : 'What needs you, and how today is going'}>
      <div className="tn-page">
        {error && (
          <StatusLine tone="orange">
            {data ? <>Could not refresh. Showing figures from <Time value={data.generated_at} />.</> : `Could not load this page: ${error}`}
          </StatusLine>
        )}
        {data ? <Attention items={data.attention} line={data.attention_line} /> : !error && <Loading />}
        {trevor.data && <BriefCard brief={trevor.data.brief} note={trevor.data.brief_note} />}
        {data && (
          <div className="tn-grid">
            {data.areas.map((a) => <AreaCard key={a.key} area={a} date={data.date} />)}
          </div>
        )}
        {trevor.data?.failures.length > 0 && <FailuresCard items={trevor.data.failures} />}
      </div>
    </Screen>
  )
}
