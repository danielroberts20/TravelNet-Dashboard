import { useState } from 'react'
import { Time } from '../../components/Time'
import { usePolling } from '../../hooks/usePolling'
import { Button, Card, Empty, Pill, Skeleton, StatusLine } from '../../ui'
import { tone } from './common'

const SHOWN = 50

/** The warnings and errors kept for the daily digest, newest first. */
export default function DigestPage() {
  const { data, error } = usePolling('/api/v1/system/digest', 60000)
  const [all, setAll] = useState(false)
  if (!data) return error ? <StatusLine tone="red">Could not load: {error}</StatusLine> : <Card><Skeleton /><Skeleton width="70%" /></Card>
  return (
    <>
      <StatusLine tone={tone(data.line.status)}>{data.line.text}</StatusLine>
      <Card title="Recent log events">
        {data.rows.length === 0 && <Empty title="Nothing here">{data.empty_text}</Empty>}
        {(all ? data.rows : data.rows.slice(0, SHOWN)).map((r, i) => (
          <div key={r.id ?? i} className="tn-item">
            <p className="tn-badges">
              <Pill tone={r.status ? tone(r.status) : 'gray'}>{r.level}</Pill>
              <span className="tn-foot">{r.at && <Time value={r.at} precision="second" />} · {r.logger}</span>
            </p>
            <p className="tn-entry-text">{r.message}</p>
          </div>
        ))}
        {data.rows.length > SHOWN && <Button kind="plain" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${data.rows.length}`}</Button>}
      </Card>
    </>
  )
}
