import { Card } from './Card'
import { describeBudget } from '../openaiBudget'
import { dayLabel } from '../time'

// Estimated remaining OpenAI prepaid credit. TravelNet computes it from the organisation's cost report (OpenAI does not
// expose the balance itself), so it is labelled an estimate and shows when it was last refreshed.
export default function OpenAiBudgetCard({ budget }) {
  const d = describeBudget(budget)
  if (d.tone === 'off') return null
  const barClass = d.tone === 'low' ? 'danger' : ''
  return (
    <>
      <div style={{ marginBottom: '8px' }}><span className="card-title">OpenAI Credit</span></div>
      <Card style={{ marginBottom: '24px' }}>
        {d.tone === 'error' ? (
          <div style={{ fontSize: '12px', color: 'var(--text-dim)' }}>{d.message}</div>
        ) : (
          <>
            <div className="grid grid-3" style={{ marginBottom: '8px' }}>
              <div><div className="stat-label">Estimated remaining</div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: '20px', color: d.tone === 'low' ? 'var(--red)' : 'var(--text-hi)' }}>{d.remaining}</div></div>
              <div><div className="stat-label">Spent since {dayLabel(d.since)}</div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: '20px', color: 'var(--text-hi)' }}>{d.spent}</div></div>
              <div><div className="stat-label">Starting credit</div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: '20px', color: 'var(--text-hi)' }}>{d.starting}</div></div>
            </div>
            <div className="progress-bar-bg" style={{ height: '6px' }}>
              <div className={`progress-bar-fill${barClass ? ' ' + barClass : ''}`} style={{ width: d.fill + '%' }} />
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-dim)', marginTop: '4px' }}>
              {d.fill}% of the starting credit left. An estimate from OpenAI's cost report{d.asOf ? `, as of ${d.asOf}` : ''}.
              {d.note && <span style={{ color: 'var(--yellow)' }}> {d.note}</span>}
            </div>
          </>
        )}
      </Card>
    </>
  )
}
