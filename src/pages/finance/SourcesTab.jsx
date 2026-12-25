import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { agoLabel, daysUntil, freshness, STATUS } from '../../hubStatus'
import { dayLabel } from '../../time'

const MODE_BADGE = { live: 'green', shadow: 'blue', off: 'dim' }

/** Where the data comes from: bank API accounts (Endute and friends) and the manual uploads. */
export default function SourcesTab({ summary, backups }) {
  if (!summary) return <div className="dim">Loading…</div>
  const accounts = summary.accounts || []
  const local = (backups && backups.local) || {}

  return (
    <div>
      <Card title="Bank API accounts" style={{ marginBottom: 18 }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Account</th><th>Mode</th><th>Last sync</th><th>Newest row</th><th>Shadow rows</th><th>Consent</th><th>Status</th></tr>
            </thead>
            <tbody>
              {accounts.length === 0 && <tr><td colSpan={7} className="dim">No bank API accounts discovered yet.</td></tr>}
              {accounts.map((a) => {
                const days = daysUntil(a.consent_renewal_due)
                const sync = freshness(a.last_sync_at, 6, 24)
                return (
                  <tr key={a.id} style={{ opacity: a.sandbox ? 0.55 : 1 }}>
                    <td>
                      <div style={{ color: 'var(--text-hi)' }}>{a.institution || a.provider} {a.name ? `· ${a.name}` : ''}</div>
                      <div className="dim" style={{ fontSize: 11 }}>{a.currency} {a.account_type || ''}{a.sandbox ? ' · sandbox' : ''}</div>
                    </td>
                    <td><Badge variant={MODE_BADGE[a.mode] || 'dim'}>{a.mode}</Badge></td>
                    <td className="mono">{a.mode === 'off' ? '—' : agoLabel(a.last_sync_at)}</td>
                    <td className="mono dim">{a.shadow_last_txn ? dayLabel(a.shadow_last_txn) : '—'}</td>
                    <td className="mono">{a.shadow_rows}</td>
                    <td className="mono">{days == null ? <span className="dim">n/a</span> : days <= 0 ? <span style={{ color: 'var(--red)' }}>expired</span> : `${days}d`}</td>
                    <td>
                      {a.last_error
                        ? <Badge variant="red" >error</Badge>
                        : a.mode === 'off' ? <span className="dim">—</span>
                        : <Badge variant={sync === STATUS.OK ? 'green' : sync === STATUS.BAD ? 'red' : 'yellow'}>{sync}</Badge>}
                      {a.last_error && <div className="dim" style={{ fontSize: 11, maxWidth: 220, wordBreak: 'break-word' }}>{a.last_error}</div>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Transactions by source">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Source</th><th>Rows</th><th>Newest transaction</th><th>Last upload</th><th>Covered to</th><th>Backup</th></tr></thead>
            <tbody>
              {summary.sources.map((s) => {
                const info = local[s.source.startsWith('wise') ? 'wise' : s.source]
                return (
                  <tr key={s.source}>
                    <td className="mono">{s.source}</td>
                    <td className="mono">{s.rows}</td>
                    <td className="mono dim">{s.last_txn ? dayLabel(s.last_txn) : '—'}</td>
                    <td className="mono">{s.last_upload ? agoLabel(s.last_upload) : <span className="dim">API / none</span>}</td>
                    <td className="mono dim">{s.covered_to || '—'}</td>
                    <td>{!info ? <span className="dim">—</span> : info.error ? <Badge variant="red">error</Badge>
                      : info.stale ? <Badge variant="yellow">stale</Badge> : <Badge variant="green">fresh</Badge>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
