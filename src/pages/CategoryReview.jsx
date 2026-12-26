import { useState, useEffect, useCallback } from 'react'
import { apiJson } from '../api'
import { Badge } from '../components/Badge'
import { Card } from '../components/Card'
import { StatTile } from '../components/StatTile'
import { useToast } from '../components/Toast'
import RecentActions from '../components/hub/RecentActions'
import {
  subOptions, isValidChoice, isChange, agreementLabel, formatAmount, confidenceTone, answerLabel,
} from '../categoryReview'
import { hintText } from '../hubStatus'
import { dayLabel } from '../time'

const SAMPLE_SIZE = 10
const keyOf = (t) => `${t.source}|${t.currency}|${t.id}`

/** One transaction: what the model chose, a one-tap "looks right", and a picker to change it. */
function ReviewRow({ item, categories, saved, onSave, busy }) {
  const [editing, setEditing] = useState(false)
  const [category, setCategory] = useState(item.category)
  const [sub, setSub] = useState(item.sub_category)

  const pickCategory = (c) => {
    setCategory(c)
    setSub(subOptions(categories, c)[0] || '')
  }
  const valid = isValidChoice(categories, category, sub)
  const hint = hintText(item)
  const suggestion = item.hint && item.hint.suggestion

  return (
    <Card style={{ marginBottom: 10, opacity: saved ? 0.6 : 1 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: '1 1 320px' }}>
          <div style={{ fontWeight: 600, wordBreak: 'break-word' }}>{item.merchant || item.description || '(no description)'}</div>
          {item.merchant && item.description && item.description !== item.merchant && (
            <div className="dim" style={{ fontSize: 12, wordBreak: 'break-word' }}>{item.description}</div>
          )}
          <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12, marginTop: 4 }}>
            {item.source ? `${String(item.source).toUpperCase()} · ` : ''}{dayLabel(item.timestamp)} · {formatAmount(item)}
            {item.transaction_detail ? ` · ${item.transaction_detail}` : ''}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div>{item.category} <span className="dim">/</span> {item.sub_category}</div>
          <Badge variant={confidenceTone(item.confidence)}>
            {item.confidence == null ? 'no score' : `model ${Math.round(item.confidence * 100)}%`}
          </Badge>
        </div>
      </div>

      {hint && !saved && (
        <div style={{ marginTop: 10, padding: '8px 12px', borderRadius: 5, fontSize: 13,
                      background: item.hint.unique ? 'var(--yellow-lo)' : 'var(--accent-lo)',
                      color: item.hint.unique ? 'var(--yellow)' : 'var(--accent)' }}>
          {hint}
          {!item.hint.unique && suggestion && (
            <button className="btn btn-primary btn-sm" style={{ marginLeft: 10 }} disabled={busy}
                    onClick={() => onSave(item, suggestion.category, suggestion.sub_category)}>
              Use {suggestion.category} / {suggestion.sub_category}
            </button>
          )}
        </div>
      )}

      {saved ? (
        <div style={{ marginTop: 10, color: 'var(--green)', fontFamily: 'var(--mono)', fontSize: 12 }}>
          ✓ {answerLabel(saved)}
        </div>
      ) : editing ? (
        <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={category} onChange={(e) => pickCategory(e.target.value)} aria-label="Category">
            {Object.keys(categories).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={sub} onChange={(e) => setSub(e.target.value)} aria-label="Sub-category">
            {subOptions(categories, category).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" disabled={busy || !valid || !isChange(item, category, sub)}
                  onClick={() => onSave(item, category, sub)}>Save change</button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
        </div>
      ) : (
        <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
          <button className="btn btn-primary btn-sm" disabled={busy}
                  onClick={() => onSave(item, item.category, item.sub_category)}>✓ Looks right</button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing(true)}>Change…</button>
        </div>
      )}
    </Card>
  )
}

/**
 * Category review: a random sample of auto-categorised transactions to confirm or correct. Answers are stored in
 * TravelNet and fed back to the categoriser as examples, so the model gets the owner's choices right next time.
 */
export default function CategoryReview({ embedded = false }) {
  const [items, setItems] = useState([])
  const [categories, setCategories] = useState({})
  const [stats, setStats] = useState(null)
  const [saved, setSaved] = useState({})          // keyOf(item) -> the saved review
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const { showToast, Toast } = useToast()

  const loadStats = useCallback(async () => {
    try { setStats(await apiJson('/api/category-review/stats')) } catch { /* the sample still works without it */ }
  }, [])

  const loadSample = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await apiJson(`/api/category-review/sample?limit=${SAMPLE_SIZE}`)
      if (data.error) throw new Error(data.error)
      setItems(data.items || [])
      setSaved({})
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    apiJson('/api/category-review/categories').then((d) => setCategories(d.categories || {})).catch(() => {})
    loadSample()
    loadStats()
  }, [loadSample, loadStats])

  const save = async (item, category, sub_category) => {
    setBusy(true)
    try {
      const resp = await apiJson('/api/category-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, source: item.source, currency: item.currency, category, sub_category }),
      })
      if (resp.error || resp.detail) throw new Error(resp.error || resp.detail)
      setSaved((s) => ({ ...s, [keyOf(item)]: resp }))
      loadStats()
    } catch (e) {
      showToast(`Not saved: ${e.message}`, 'var(--red)')
    } finally {
      setBusy(false)
    }
  }

  // An undone answer goes back to unanswered in the sample on screen.
  const undone = (entry) => {
    if (entry.tx) setSaved((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== entry.tx)))
    loadStats()
  }

  const answered = Object.keys(saved).length
  const done = items.length > 0 && answered === items.length

  return (
    <div>
      {embedded ? (
        <p className="dim" style={{ marginTop: 0 }}>
          Check how the categoriser did. Your answers are saved and used as examples the next time it runs.
        </p>
      ) : (
        <div className="page-header">
          <h1>Category review</h1>
          <p>Check how the categoriser did. Your answers are saved and used as examples the next time it runs.</p>
        </div>
      )}

      {stats && (
        <div className="grid grid-3" style={{ marginBottom: 18 }}>
          <StatTile label="Reviewed" value={String(stats.reviewed)} sub={`${stats.corrected} changed`} />
          <StatTile label="Model was right" value={agreementLabel(stats)} sub="of the rows you reviewed" />
          <StatTile label="Still unchecked" value={String(stats.waiting)} sub="auto-categorised rows" />
        </div>
      )}

      {error && <Card><span style={{ color: 'var(--red)' }}>Could not load a sample: {error}</span></Card>}
      {loading && <div className="dim">Loading…</div>}
      {!loading && !error && items.length === 0 && <Card>Nothing left to review. 🎉</Card>}

      {items.map((item) => (
        <ReviewRow key={keyOf(item)} item={item} categories={categories} busy={busy}
                   saved={saved[keyOf(item)]} onSave={save} />
      ))}

      {items.length > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14 }}>
          <button className={`btn ${done ? 'btn-primary' : 'btn-ghost'}`} onClick={loadSample} disabled={loading}>
            {done ? 'Next sample' : 'Skip to a new sample'}
          </button>
          <span className="dim" style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>{answered} of {items.length} answered</span>
        </div>
      )}
      <RecentActions domain="finance" version={answered} onUndone={undone} />
      <Toast />
    </div>
  )
}
