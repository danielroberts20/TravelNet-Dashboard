// The one layout for every model: a sentence, a picture, then "How sure is this?". The server sends the words
// (insights.py); pictures.js says how each is drawn.
import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Time } from '../components/Time'
import { Icon, Insight } from '../ui'
import { PICTURES } from './pictures'

const NOTE = { shadow: 'Shadow', off: 'Off', rule: 'A rule' }
const MODE = {
  shadow: 'Shadow: shown here, but nothing relies on it yet',
  live: 'Live', off: 'Off', rule: 'A fixed rule, not a model',
}

function HowSure({ model, how, data, Sure }) {
  return (
    <>
      <dl className="tn-facts tn-facts-stack">
        <div><dt>Score</dt><dd>{how.score}</dd></div>
        <div><dt>Shadow or live</dt><dd>{MODE[how.mode] || how.mode || 'Not run yet'}</dd></div>
        <div><dt>Data needed</dt><dd>{how.data_needed}</dd></div>
        <div><dt>Last run</dt><dd>{how.last_run_at ? <Time value={how.last_run_at} /> : '—'}</dd></div>
      </dl>
      {Sure && data && <Sure data={data} />}
      <Link className="tn-more-link" to={`/insights/models?model=${model}`}>
        <span>This model in Insights</span><Icon name="chevron" size={16} />
      </Link>
    </>
  )
}

function One({ insight }) {
  const { key, title, sentence, data, how, review } = insight
  const { default: Picture, Sure } = PICTURES[key] || {}
  // A finding on the Insights page links to /location/trips#key.
  const ref = useRef(null)
  const { hash } = useLocation()
  useEffect(() => {
    if (hash === `#${key}`) ref.current?.scrollIntoView({ block: 'start' })
  }, [hash, key])
  return (
    <div ref={ref} id={key}>
    <Insight
      title={title} sentence={sentence} note={NOTE[how.mode]}
      howSure={<HowSure model={key} how={how} data={data} Sure={Sure} />}
      picture={(
        <>
          {how.last_error && <p className="tn-note tn-tone-red">Last run failed: {how.last_error}</p>}
          {Picture && data && <Picture data={data} />}
          {review && (
            <Link className="tn-more-link" to={review.link}>
              <span>{review.text}</span><Icon name="chevron" size={16} />
            </Link>
          )}
        </>
      )}
    />
    </div>
  )
}

export default function InsightList({ insights }) {
  return (insights || []).map((i) => <One key={i.key} insight={i} />)
}
