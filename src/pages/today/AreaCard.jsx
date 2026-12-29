import { useState } from 'react'
import { apiJson } from '../../api'
import { Link } from 'react-router-dom'
import { Time } from '../../components/Time'
import { withWeekdays } from '../../time'
import { DESTINATIONS } from '../../menu'
import { Button, Fold, Pill, Row, STATUS_TONE } from '../../ui'

const STATUS_WORD = { ok: 'OK', warn: 'Check', bad: 'Problem', unknown: 'Unknown' }

// Trevor is sent the area's status lines; the server adds why each warning is there. The reasons still show if Trevor
// cannot answer. Explanations are cached by Trevor, so asking twice about the same facts is free.
function Explain({ area, date }) {
  const [state, setState] = useState(null)

  async function ask() {
    setState({ busy: true })
    try {
      const d = await apiJson('/api/trevor/explain', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: `card:${area.key}:${date}`, facts: { card: area.title, date, lines: area.lines.map((l) => ({ label: l.label, value: l.headline, status: l.status })) } }),
      })
      const e = d.insight?.explanation
      const msg = d.status === 'paused' ? 'Insights are paused.' : d.status === 'unavailable' ? 'Trevor is not reachable.' : 'No explanation this time.'
      setState({ ...(e ? { e } : { msg }), why: d.why || [] })
    } catch {
      setState({ msg: 'Trevor is not reachable.' })
    }
  }

  return (
    <>
      <div className="tn-actions">
        <Button kind="tinted" tone="trevor" disabled={state?.busy} onClick={ask}>{state?.busy ? 'Thinking…' : 'Ask Trevor to explain'}</Button>
      </div>
      {state && !state.busy && (
        <div role="status">
          {state.msg && <p>{state.msg}</p>}
          {state.e && (
            <div className="tn-trevor-box tn-tone-trevor">
              <p>{state.e.summary}</p>
              {!state.why?.length && (
                <ul className="tn-bullets">
                  {state.e.reasons.map((r, i) => <li key={i}>{r.text}</li>)}
                  {state.e.uncertainty && <li>{state.e.uncertainty}</li>}
                </ul>
              )}
            </div>
          )}
          {(state.why || []).map((w) => (
            <div key={w.label}>
              <Link className="tn-more-link" to={w.link}>{w.label} →</Link>
              <ul className="tn-bullets">{w.lines.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

/** One area: the day so far, then how its data is doing, folded away. */
export default function AreaCard({ area, date }) {
  const { icon, tone } = DESTINATIONS.find((d) => d.to === area.link) || {}
  return (
    <section className="tn-card">
      <div className="tn-wrap">
        <Row icon={icon} tone={tone} to={area.link} title={<span className="tn-headline">{area.title}</span>} />
      </div>
      {area.figures.length > 0 ? (
        <dl className="tn-facts">
          {area.figures.map((f) => (
            <div key={f.key}>
              <dt>{f.label}</dt>
              <dd>
                {f.value}
                {f.since && <span className="tn-cell-note">since <Time value={f.since} /></span>}
                {!f.since && f.note && <span className="tn-cell-note">{withWeekdays(f.note)}</span>}
              </dd>
            </div>
          ))}
        </dl>
      ) : <p className="tn-foot">These figures could not be read.</p>}
      {area.lines.length > 0 && (
        <Fold label="Data status" note={<Pill tone={STATUS_TONE[area.status]}>{area.check}</Pill>}>
          <div className="tn-rows tn-wrap">
            {area.lines.map((l) => (
              <Row key={l.key} to={l.link || undefined} title={l.label}
                sub={withWeekdays([l.headline, l.detail].filter(Boolean).join(' · '))}
                value={<Pill tone={STATUS_TONE[l.status]}>{STATUS_WORD[l.status]}</Pill>} />
            ))}
          </div>
          <Explain area={area} date={date} />
        </Fold>
      )}
    </section>
  )
}
