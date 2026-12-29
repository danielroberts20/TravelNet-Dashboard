import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import CategoriserReport from '../../components/CategoriserReport'
import CoverageCard from '../../components/CoverageCard'
import { Time } from '../../components/Time'
import { Card, Icon, Pill } from '../../ui'
import { InsightsScreen, useInsights } from '../Insights'
import { FeaturePipeline, MlTables } from './DataBehind'

const TONE = { live: 'green', shadow: 'orange', rule: 'blue' }

function Model({ model, open }) {
  const ref = useRef(null)
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: 'start' })
  }, [open])
  return (
    <details ref={ref} className="tn-model" id={model.key} open={open || undefined}>
      <summary>
        <span className="tn-row-main">
          <span className="tn-row-title">{model.name}</span>
          <span className="tn-row-sub">{model.area}{model.last_error ? ' · last run failed' : ''}</span>
        </span>
        <Pill tone={model.last_error ? 'red' : TONE[model.mode] || 'gray'}>{model.mode_label}</Pill>
        <Icon name="chevron" size={16} className="tn-chevron" />
      </summary>
      <dl className="tn-facts tn-facts-stack">
        <div><dt>Score against the simple method</dt><dd>{model.score}</dd></div>
        <div><dt>Data needed</dt><dd>{model.data_needed}</dd></div>
        <div><dt>Last run</dt><dd>{model.last_run_at ? <Time value={model.last_run_at} /> : '—'}</dd></div>
        {model.last_error && <div><dt>Error</dt><dd className="tn-tone-red">{model.last_error}</dd></div>}
        {model.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
      </dl>
      {model.page && (
        <Link className="tn-more-link" to={model.page.link}>
          <span>{model.page.text}</span><Icon name="chevron" size={16} />
        </Link>
      )}
    </details>
  )
}

/** Every model in one list, then the accuracy report and the data behind the models. */
export default function ModelsTab() {
  const { data, error } = useInsights('/api/v1/insights/models')
  const [search] = useSearchParams()
  const wanted = search.get('model')
  return (
    <InsightsScreen data={data} error={error}>
      {data && (
        <Card title="Models">
          <div className="tn-rows tn-wrap">
            {data.models.map((m) => <Model key={m.key} model={m} open={m.key === wanted} />)}
          </div>
        </Card>
      )}
      <CategoriserReport />
      <CoverageCard />
      <FeaturePipeline />
      <MlTables />
    </InsightsScreen>
  )
}
