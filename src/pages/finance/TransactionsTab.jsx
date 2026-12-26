import { useCallback, useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { money } from '../../hubStatus'
import SpendNotesCard from './SpendNotesCard'
import { dayLabel } from '../../time'
import { useTime } from '../../contexts/TimeContext'

const PAGE = 50

/** The transaction list: search, filter, and name a transaction (opens the naming dialog via `onName`). */
export default function TransactionsTab({ summary, onName, refreshKey, showToast, onChange }) {
  const { fmt: fmtTime } = useTime()
  const [q, setQ] = useState('')
  const [source, setSource] = useState('')
  const [currency, setCurrency] = useState('')
  const [category, setCategory] = useState('')
  const [named, setNamed] = useState('')
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const params = new URLSearchParams({ limit: PAGE, offset })
    Object.entries({ q, source, currency, category, named }).forEach(([k, v]) => v && params.set(k, v))
    try {
      const d = await apiJson(`/api/finance/transactions?${params}`)
      if (d.error) throw new Error(d.error)
      setData(d)
      setError(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [q, source, currency, category, named, offset])

  // Typing in the search box waits a moment so each keystroke is not a request.
  useEffect(() => {
    const id = setTimeout(load, q ? 300 : 0)
    return () => clearTimeout(id)
  }, [load, q, refreshKey])

  const reset = (setter) => (e) => { setter(e.target.value); setOffset(0) }
  const sources = (summary?.sources || []).map((s) => s.source)
  const categories = (summary?.spend_by_category || []).map((c) => c.category).filter((c) => c !== 'Uncategorised')
  const items = data?.items || []
  const total = data?.total || 0

  return (
    <div>
      <SpendNotesCard refreshKey={refreshKey} showToast={showToast} onChange={onChange} />
      <div className="browse-toolbar">
        <input type="text" placeholder="Search merchant, description, name…" value={q} onChange={reset(setQ)}
               style={{ flex: '1 1 240px', width: 'auto', minWidth: 200 }} aria-label="Search transactions" />
        <select className="browse-select" value={source} onChange={reset(setSource)} aria-label="Source">
          <option value="">All sources</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="browse-select" value={currency} onChange={reset(setCurrency)} aria-label="Currency">
          <option value="">All currencies</option>
          {['GBP', 'AUD', 'USD', 'NZD', 'CAD', 'EUR'].map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="browse-select" value={category} onChange={reset(setCategory)} aria-label="Category">
          <option value="">All categories</option>
          <option value="__none__">Uncategorised</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="browse-select" value={named} onChange={reset(setNamed)} aria-label="Named">
          <option value="">Named or not</option>
          <option value="yes">Named</option>
          <option value="no">Not named</option>
        </select>
      </div>

      {error && <Card><span style={{ color: 'var(--red)' }}>Could not load transactions: {error}</span></Card>}
      <Card>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Name</th><th>Amount</th><th>Category</th><th>Place</th><th /></tr></thead>
            <tbody>
              {loading && !items.length && <tr><td colSpan={6} className="dim">Loading…</td></tr>}
              {!loading && !items.length && <tr><td colSpan={6} className="dim">No transactions match.</td></tr>}
              {items.map((t) => (
                <tr key={`${t.source}|${t.currency}|${t.id}`}>
                  <td className="mono dim" style={{ whiteSpace: 'nowrap' }}>{dayLabel(t.timestamp)}</td>
                  <td style={{ maxWidth: 280, wordBreak: 'break-word' }}>
                    <div style={{ color: 'var(--text-hi)' }}>{t.display_name || t.merchant || t.description || '—'}</div>
                    {t.display_name && (t.merchant || t.description) && (
                      <div className="dim" style={{ fontSize: 11 }}>{t.merchant || t.description}</div>
                    )}
                    {/* In the first columns so it can be reached on a phone without scrolling sideways. */}
                    <button type="button" className="link-btn" onClick={() => onName(t)}
                            title={t.note_at ? `Noted ${fmtTime(t.note_at)}` : undefined}
                            style={{ background: 'none', border: 'none', padding: '4px 0 0', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                                     fontSize: 12, color: t.note ? 'var(--text-hi)' : 'var(--text-dim)' }}>
                      {t.note ? <><span aria-hidden="true">📝 </span>{t.note}</> : '+ note'}
                    </button>
                  </td>
                  <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                    {money(t.amount, t.currency)}
                    {t.currency !== 'GBP' && t.amount_gbp != null && <div className="dim" style={{ fontSize: 11 }}>{money(t.amount_gbp)}</div>}
                  </td>
                  <td>
                    {t.category ? <>{t.category}<div className="dim" style={{ fontSize: 11 }}>{t.sub_category}</div></> : <Badge variant="yellow">none</Badge>}
                  </td>
                  <td>
                    {t.place ? <>{t.place}{t.sub_place && <div className="dim" style={{ fontSize: 11 }}>{t.sub_place}</div>}</> : <span className="dim">—</span>}
                    {t.origin === 'rule' && <div className="dim" style={{ fontSize: 10 }}>auto</div>}
                  </td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => onName(t)}>{t.display_name || t.place || t.note ? 'Edit' : 'Name…'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="pagination" style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
        <button className="btn btn-ghost btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>← Newer</button>
        <span className="dim mono" style={{ fontSize: 12 }}>
          {total ? `${offset + 1}–${Math.min(offset + PAGE, total)} of ${total}` : '0'}
        </span>
        <button className="btn btn-ghost btn-sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Older →</button>
      </div>
    </div>
  )
}
