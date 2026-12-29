/**
 * How accurate transaction categorisation is, on a fixed set of reviewed transactions. TravelNet's
 * evaluate-categoriser flow writes the report; this only shows it.
 */
import { useEffect, useState } from 'react'
import { apiJson } from '../api'
import { Time } from './Time'
import { calibrationPoints, categoryRows, confusionGrid, defaultMethod, headline, pct, range, shadowLine } from '../categoriserReport'
import { dayLabel } from '../time'
import { Card, Field, Fold } from '../ui'

const CHART = 180

function Calibration({ method }) {
  if (!method.calibration) return <p>This method gives no confidence, so there is nothing to compare.</p>
  return (
    <>
      <svg className="tn-plot" viewBox={`-6 -6 ${CHART + 12} ${CHART + 12}`} style={{ maxWidth: 240 }} role="img"
        aria-label="Stated confidence against share actually right">
        <rect x="0" y="0" width={CHART} height={CHART} fill="none" stroke="var(--tn-separator)" />
        <line x1="0" y1={CHART} x2={CHART} y2="0" stroke="var(--tn-text-2)" strokeDasharray="4 4" />
        {calibrationPoints(method, CHART).map((p) => (
          <circle key={p.from} cx={p.x} cy={p.y} r="4" fill="var(--tn-blue)">
            <title>{`${p.n} rows: said ${pct(p.confidence)}, right ${pct(p.accuracy)}`}</title>
          </circle>
        ))}
      </svg>
      <table className="tn-table">
        <thead><tr><th>Said</th><th>Rows</th><th>Right</th></tr></thead>
        <tbody>
          {method.calibration.bins.map((b) => (
            <tr key={b.from}><td>{pct(b.confidence)}</td><td>{b.n}</td><td>{pct(b.accuracy)}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="tn-foot">Average gap: {pct(method.calibration.ece)}. Points on the dashed line are honest.</p>
    </>
  )
}

function Confusion({ method }) {
  const { names, rows } = confusionGrid(method)
  return (
    <div className="tn-table-wrap">
      <table className="tn-table">
        <thead>
          <tr><th>Your answer ↓ / said →</th>{names.map((n, i) => <th key={n} title={n}>{i + 1}</th>)}</tr>
        </thead>
        <tbody>
          {names.map((actual, i) => (
            <tr key={actual}>
              <td>{i + 1}. {actual}</td>
              {rows[i].map((n, j) => (
                <td key={names[j]} title={`${actual} said to be ${names[j]}: ${n}`}
                  className={i === j ? 'tn-tone-green' : 'tn-tone-red'}>
                  <span style={{ color: n === 0 ? 'transparent' : 'var(--tone-text)' }}>{n}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function CategoriserReport() {
  const [report, setReport] = useState(null)
  const [chosen, setChosen] = useState('')

  useEffect(() => {
    apiJson('/api/categoriser-report').then((d) => setReport(d.report || null)).catch(() => {})
  }, [])

  if (!report?.methods?.length) return null
  const method = report.methods.find((m) => m.key === (chosen || defaultMethod(report))) || report.methods[0]
  const { holdout, llm } = report

  return (
    <Card title="Categoriser accuracy">
      <dl className="tn-facts tn-facts-stack">
        {headline(report).map((t) => (
          <div key={t.label}><dt>{t.label}</dt><dd><span className="tn-num">{t.value}</span> <span className="tn-foot">{t.sub}</span></dd></div>
        ))}
      </dl>
      {shadowLine(report.shadow) && <p className="tn-note">{shadowLine(report.shadow)}</p>}
      {llm?.note && <p className="tn-note">{llm.note}</p>}

      <Fold label="Compare all methods">
        <div>
          <p>
            {holdout.n} reviewed transactions from {dayLabel(holdout.from)} to {dayLabel(holdout.to)}. Each method learned
            only from older ones. Updated <Time value={report.generated_at} />.
          </p>
          <div className="tn-table-wrap">
            <table className="tn-table">
              <thead>
                <tr>
                  <th>Method</th><th>Right subcategory</th><th>Right category</th>
                  <th>New names</th><th>Rows answered</th><th>Sent to OpenAI</th>
                </tr>
              </thead>
              <tbody>
                {report.methods.map((m) => (
                  <tr key={m.key}>
                    <td style={{ minWidth: 160 }}>{m.name}</td>
                    <td>{pct(m.accuracy_sub)}<span className="tn-cell-note">{range(m.interval_sub)}</span></td>
                    <td>{pct(m.accuracy_cat)}</td>
                    <td>{pct(m.new_names?.accuracy_sub)}</td>
                    <td>{pct(m.coverage)}</td>
                    <td>{pct(m.openai_share)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            The range is what chance alone could move the figure by. New names are the {holdout.new_names ?? 0} test rows
            whose merchant, payee or description never appeared before: the closest thing to arriving somewhere new.
          </p>
        </div>
      </Fold>

      <Fold label="Categories, confidence and mistakes">
        <div>
          <Field label="Detail for" as="select" value={method.key} onChange={(e) => setChosen(e.target.value)}>
            {report.methods.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
          </Field>
          <h4 className="tn-sub">By category</h4>
          <div className="tn-table-wrap">
            <table className="tn-table">
              <thead><tr><th>Category</th><th>Rows</th><th>Precision</th><th>Recall</th><th>F1</th></tr></thead>
              <tbody>
                {categoryRows(method).map((r) => (
                  <tr key={r.category}>
                    <td>{r.category}</td><td>{r.support}</td><td>{pct(r.precision)}</td><td>{pct(r.recall)}</td><td>{pct(r.f1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h4 className="tn-sub">Confidence against reality</h4>
          <Calibration method={method} />
          <h4 className="tn-sub">Confusion matrix</h4>
          <Confusion method={method} />
        </div>
      </Fold>
    </Card>
  )
}
