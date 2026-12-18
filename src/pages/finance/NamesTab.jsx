import { useState } from 'react'
import { apiJson } from '../../api'
import { Card } from '../../components/Card'
import { usePolling } from '../../hooks/usePolling'
import { money } from '../../hubStatus'

/**
 * Name rules and the merchants that most need one. Removing a rule undoes the names it applied (names set by hand on a
 * single transaction stay). "Run rules now" names any new matching transactions; it also runs after every categorise.
 */
export default function NamesTab({ onName, refreshKey, showToast, onChange }) {
  const rules = usePolling(`/api/finance/aliases?k=${refreshKey}`, 60000)
  const unnamed = usePolling(`/api/finance/unnamed-merchants?k=${refreshKey}`, 120000)
  const [busy, setBusy] = useState(false)
  const [sugg, setSugg] = useState({})
  const [asking, setAsking] = useState(false)

  const call = async (path, method, okMessage) => {
    setBusy(true)
    try {
      const r = await apiJson(path, { method, headers: { 'Content-Type': 'application/json' } })
      if (r.error || r.detail) throw new Error(typeof r.detail === 'string' ? r.detail : r.error)
      showToast(okMessage(r), 'var(--green)')
      await Promise.all([rules.reload(), unnamed.reload()])
      onChange()
    } catch (e) {
      showToast(`Failed: ${e.message}`, 'var(--red)')
    } finally {
      setBusy(false)
    }
  }

  const suggest = async () => {
    setAsking(true)
    try {
      const r = await apiJson('/api/trevor/propose-names', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ merchants: candidates.slice(0, 12).map((m) => ({ name: m.name, n: m.n, amount: m.amount, currency: m.currency })) }),
      })
      if (r.error) throw new Error(r.error)
      setSugg(r.proposals || {})
      showToast(r.paused ? 'Trevor insights are paused' : 'Suggestions ready', r.paused ? 'var(--yellow)' : 'var(--green)')
    } catch (e) {
      showToast(`Failed: ${e.message}`, 'var(--red)')
    } finally {
      setAsking(false)
    }
  }

  const accept = async (m, name) => {
    setBusy(true)
    try {
      const r = await apiJson('/api/finance/aliases', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: m.id, source: m.source, currency: m.currency, friendly_name: name, apply: true }),
      })
      if (r.error || r.detail) throw new Error(typeof r.detail === 'string' ? r.detail : r.error)
      showToast(`Rule saved: ${r.applied} named` + (r.flagged ? `, ${r.flagged} flagged for review` : ''), 'var(--green)')
      await Promise.all([rules.reload(), unnamed.reload()])
      onChange()
    } catch (e) {
      showToast(`Failed: ${e.message}`, 'var(--red)')
    } finally {
      setBusy(false)
    }
  }

  const list = rules.data?.rules || []
  const candidates = unnamed.data?.merchants || []

  return (
    <div>
      <Card title="Name rules" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10, alignItems: 'center' }}>
          <button className="btn btn-ghost btn-sm" disabled={busy}
                  onClick={() => call('/api/finance/aliases/apply', 'POST', (r) => `${r.applied} named, ${r.flagged} flagged`)}>
            Run rules now
          </button>
          <span className="dim" style={{ fontSize: 12 }}>
            A rule matches the same merchant at a similar amount. An amount far from the usual one is flagged for review, not named.
          </span>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Merchant</th><th>Usual amount</th><th>Name</th><th>Place</th><th>Named</th><th /></tr></thead>
            <tbody>
              {rules.loading && <tr><td colSpan={6} className="dim">Loading…</td></tr>}
              {!rules.loading && list.length === 0 && <tr><td colSpan={6} className="dim">No rules yet. Name a transaction to make one.</td></tr>}
              {list.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.merchant_key}</td>
                  <td className="mono">{money(r.amount_centre, r.currency)}</td>
                  <td>{r.friendly_name || <span className="dim">—</span>}</td>
                  <td>{r.place ? <>{r.place}{r.sub_place && <div className="dim" style={{ fontSize: 11 }}>{r.sub_place}</div>}</> : <span className="dim">—</span>}</td>
                  <td className="mono">{r.applied_count}</td>
                  <td>
                    <button className="btn btn-danger btn-sm" disabled={busy}
                            onClick={() => window.confirm(`Remove this rule and the ${r.applied_count} names it applied?`)
                              && call(`/api/finance/aliases/${r.id}`, 'DELETE', (x) => `Rule removed, ${x.removed_annotations} names undone`)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Merchants worth naming">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
          <span className="dim" style={{ fontSize: 12 }}>Seen at least twice, with no name yet. Most frequent first.</span>
          <button className="btn btn-sm tv-insight-btn" disabled={asking || candidates.length === 0} onClick={suggest}>
            {asking ? 'Asking Trevor…' : 'Suggest names with Trevor'}
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Merchant</th><th>Times</th><th>Total (GBP)</th><th /></tr></thead>
            <tbody>
              {unnamed.loading && <tr><td colSpan={4} className="dim">Loading…</td></tr>}
              {!unnamed.loading && candidates.length === 0 && <tr><td colSpan={4} className="dim">Every repeat merchant has a name.</td></tr>}
              {candidates.map((m) => (
                <tr key={m.name}>
                  <td style={{ wordBreak: 'break-word' }}>{m.name}</td>
                  <td className="mono">{m.n}</td>
                  <td className="mono">{money(m.gbp)}</td>
                  <td>
                    {sugg[m.name] && (
                      <button className="btn btn-sm tv-insight-btn" disabled={busy} title={sugg[m.name].why}
                              onClick={() => accept(m, sugg[m.name].friendly_name)}>
                        Save as “{sugg[m.name].friendly_name}”
                      </button>
                    )}{' '}
                    <button className="btn btn-ghost btn-sm"
                            onClick={() => onName({ id: m.id, source: m.source, currency: m.currency, amount: m.amount, merchant: m.name })}>
                      Name…
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
