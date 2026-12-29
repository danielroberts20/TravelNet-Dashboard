import { Link } from 'react-router-dom'
import { Card, Icon, Pill } from '../../ui'
import { InsightsScreen, useInsights } from '../Insights'

const More = ({ to, children }) => (
  <Link className="tn-more-link" to={to}><span>{children}</span><Icon name="chevron" size={16} /></Link>
)

/** The latest sentence from each model, newest first, each leading to where it lives. */
export default function FindingsTab() {
  const { data, error } = useInsights('/api/v1/insights/findings')
  return (
    <InsightsScreen data={data} error={error}>
      <div className="tn-grid">
        {data?.findings.map((f) => (
          <Card key={f.key} title={f.title}
            aside={f.mode === 'shadow' && <Pill tone="orange">{f.mode_label}</Pill>}>
            <p className="tn-finding">{f.sentence}</p>
            <div className="tn-finding-links">
              <More to={f.page.link}>{f.page.text}</More>
              <More to={f.model_link}>How sure is this?</More>
            </div>
          </Card>
        ))}
      </div>
      {data?.quiet && (
        <p className="tn-foot">
          <Link to="/insights/models">{data.quiet.text}</Link>
        </p>
      )}
    </InsightsScreen>
  )
}
