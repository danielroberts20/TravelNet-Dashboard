import { useCallback, useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { Button, Card, Screen, SectionTabs, Skeleton, StatusLine, STATUS_TONE } from '../../ui'

const tabs = (reviewCount) => [
  { to: '/finance/spending', label: 'Spending' },
  { to: '/finance/transactions', label: 'Transactions' },
  { to: '/finance/merchants', label: 'Merchants' },
  { to: '/finance/sources', label: 'Sources' },
  { to: '/review?area=finance', label: 'Review', badge: reviewCount },
]

/**
 * The frame the Finance pages share: the one line about the feeds (from the server), the section tabs, a placeholder
 * while the first answer loads and, if a later refresh fails, the last good page stays.
 */
export function FinanceScreen({ data, error, children }) {
  const line = data?.line
  return (
    <Screen title="Finance">
      <div className="tn-page">
        {line ? <StatusLine tone={STATUS_TONE[line.status] || 'gray'} to={line.link || undefined}>{line.text}</StatusLine>
          : error ? <StatusLine tone="red">Could not load this page: {error}</StatusLine>
            : <StatusLine tone="gray">Loading…</StatusLine>}
        <SectionTabs label="Finance" tabs={tabs(data?.review_count)} />
        {!data && !error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
        {children}
      </div>
    </Screen>
  )
}

/** A short message over the foot of the page. `say(text)` shows it for a few seconds; `warn` outlines it. */
export function useNotice() {
  const [notice, setNotice] = useState(null)
  const say = useCallback((text, { warn = false } = {}) => setNotice({ text, warn }), [])
  useEffect(() => {
    if (!notice) return undefined
    const id = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(id)
  }, [notice])
  const element = notice && (
    <div className={`tn-bar-fixed${notice.warn ? ' tn-bar-warn' : ''}`} role="status">
      <span>{notice.text}</span>
      <Button kind="plain" onClick={() => setNotice(null)}>Close</Button>
    </div>
  )
  return [element, say]
}

/** A write route answers {error} or {detail} when it refused; this returns the answer or throws that text. */
export async function send(path, method, body) {
  const r = await apiJson(path, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  })
  if (r.error || r.detail) throw new Error(typeof r.detail === 'string' ? r.detail : r.error || 'Not saved')
  return r
}

/** Known places and their sub-places, for the naming sheet. */
export function usePlaces() {
  const [places, setPlaces] = useState([])
  useEffect(() => {
    apiJson('/api/finance/places').then((d) => setPlaces(d.places || [])).catch(() => {})
  }, [])
  return places
}
