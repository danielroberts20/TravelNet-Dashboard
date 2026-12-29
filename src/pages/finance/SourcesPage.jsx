import { usePolling } from '../../hooks/usePolling'
import { dayLabel } from '../../time'
import { Card, Pill, Row, STATUS_TONE } from '../../ui'
import { FinanceScreen } from './FinanceScreen'

/**
 * Where the money data comes from: the checks, the bank feed accounts and the uploads. It stays here until System,
 * Data health takes every source in one list.
 */
export default function SourcesPage() {
  const page = usePolling('/api/v1/finance/sources', 60000)
  const checks = usePolling('/api/v1/finance/cards', 60000)
  const data = page.data

  return (
    <FinanceScreen data={data} error={page.error}>
      {checks.data && (
        <Card title="Checks">
          <div className="tn-rows tn-wrap">
            {checks.data.cards.map((c) => (
              <Row key={c.key} title={c.label} sub={c.detail}
                to={c.link && c.link !== '/finance/sources' ? c.link : undefined}
                value={<Pill tone={STATUS_TONE[c.status] || 'gray'}>{c.headline}</Pill>} />
            ))}
          </div>
        </Card>
      )}
      {data && (
        <>
          <Card title="Bank accounts">
            <div className="tn-rows tn-wrap">
              {data.accounts.length === 0 && <p className="tn-foot">No bank feed accounts found yet.</p>}
              {data.accounts.map((a) => (
                <Row key={a.id} title={a.title}
                  value={<Pill tone={STATUS_TONE[a.status] || 'gray'}>{a.status_label}</Pill>}
                  sub={<>
                    {[a.kind, a.sandbox && 'sandbox', `mode ${a.mode}`, a.synced && `synced ${a.synced}`].filter(Boolean).join(' · ')}
                    <span className="tn-cell-note">
                      {[a.newest_day && `Newest ${dayLabel(a.newest_day)}`, (a.mode === 'shadow' || a.shadow_rows > 0) && `${a.shadow_rows} shadow rows`]
                        .filter(Boolean).join(' · ')}
                    </span>
                    {a.consent && <span className={`tn-cell-note${a.consent_status === 'ok' ? '' : ` tn-tone-text tn-tone-${STATUS_TONE[a.consent_status]}`}`}>{a.consent}</span>}
                    {a.error && <span className="tn-cell-note tn-tone-text tn-tone-red">{a.error}</span>}
                  </>} />
              ))}
            </div>
          </Card>

          <Card title="Transactions by source">
            <div className="tn-rows tn-wrap">
              {data.sources.length === 0 && <p className="tn-foot">No transactions yet.</p>}
              {data.sources.map((s) => (
                <Row key={s.source} title={s.source}
                  value={s.backup && <Pill tone={STATUS_TONE[s.backup.status]}>{s.backup.label}</Pill>}
                  sub={<>
                    {[s.rows_text, s.newest_day && `newest ${dayLabel(s.newest_day)}`].filter(Boolean).join(' · ')}
                    <span className="tn-cell-note">
                      {[s.uploaded ? `Uploaded ${s.uploaded}` : 'No uploads', s.covered_to && `covered to ${dayLabel(s.covered_to)}`]
                        .filter(Boolean).join(' · ')}
                    </span>
                  </>} />
              ))}
            </div>
          </Card>
        </>
      )}
    </FinanceScreen>
  )
}
