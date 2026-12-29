import { Legend } from '../../ui'

const HEIGHT = 80

/** Processor load and memory of the TravelNet Pi over time, both on one scale from 0 to 100%. */
export default function Trend({ trend }) {
  const line = (values) => values.map((v, i) => (v == null ? null
    : `${((i * 300) / Math.max(values.length - 1, 1)).toFixed(1)},${(HEIGHT - 2 - (Math.min(v, 100) / 100) * (HEIGHT - 4)).toFixed(1)}`)).filter(Boolean).join(' ')
  const top = (values) => Math.max(...values.map((v) => v || 0))
  return (
    <>
      <svg className="tn-chart tn-line" viewBox={`0 0 300 ${HEIGHT}`} preserveAspectRatio="none" role="img"
        aria-label={`${trend.text}: load up to ${top(trend.load)}%, memory up to ${top(trend.memory)}%`}>
        <polyline className="tn-tone-blue" points={line(trend.load)} />
        <polyline className="tn-tone-teal" points={line(trend.memory)} />
      </svg>
      <Legend items={[{ label: `Load, up to ${top(trend.load)}%`, tone: 'blue' }, { label: `Memory, up to ${top(trend.memory)}%`, tone: 'teal' }]} />
      <p className="tn-foot">{trend.text}, from 0 to 100%.</p>
    </>
  )
}
