import { useState } from 'react'
import FeatureCorrelations from '../../components/FeatureCorrelations'
import { Time } from '../../components/Time'
import { Button, Card, Check, Row, Segmented } from '../../ui'
import { InsightsScreen, useInsights } from '../Insights'

const SAME = 'Same day', NEXT = 'Next day'
const wide = () => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 900px)').matches

/** The strongest links as a list; the full matrix with every pair is one tap away. */
export default function ConnectionsTab() {
  const [lag, setLag] = useState(0)
  const [sameFamily, setSameFamily] = useState(false)
  const [matrix, setMatrix] = useState(wide)
  const [picked, setPicked] = useState(null)   // {x, y, lag, n} from the list
  const { data, error } = useInsights(`/api/v1/insights/connections?lag=${lag}&same_family=${sameFamily ? 1 : 0}`)

  const open = (link) => {
    setPicked((before) => ({ x: link.x, y: link.y, lag, n: (before?.n || 0) + 1 }))
    setMatrix(true)
  }

  return (
    <InsightsScreen data={data} error={error}>
      {data && (
        <Card title="Strongest links">
          <p className="tn-note">{data.note}</p>
          <Segmented label="Same day or next day" options={[SAME, NEXT]} value={lag ? NEXT : SAME}
            onChange={(v) => setLag(v === NEXT ? 1 : 0)} />
          <Check label="Include pairs from the same family" checked={sameFamily} onChange={setSameFamily} />
          {data.links.length === 0 ? <p className="tn-note">{data.empty_text}</p> : (
            <div className="tn-rows tn-wrap">
              {data.links.map((l) => (
                <Row key={`${l.x}|${l.y}`} title={l.title} sub={l.sentence} onClick={() => open(l)} />
              ))}
            </div>
          )}
          {data.run_text && (
            <p className="tn-foot">{data.run_text} Last run <Time value={data.finished_at} />.</p>
          )}
        </Card>
      )}
      {data && (
        <Card title="Every pair">
          {matrix
            ? <FeatureCorrelations key={picked?.n || 0} initialLag={picked?.lag ?? 0} reveal={!!picked}
                initialSelection={picked && { x: picked.x, y: picked.y }} />
            : <Button kind="tinted" onClick={() => setMatrix(true)}>Show the full matrix</Button>}
        </Card>
      )}
    </InsightsScreen>
  )
}
