// The other ways into the queue: groups of look-alike cards, recent answers, what was handled without you, the rules,
// and the offer to make one. All wording comes from the server.
import { useEffect, useState } from 'react'
import { Time } from '../../components/Time'
import { usePolling } from '../../hooks/usePolling'
import { offerLine, ruleBody } from '../../reviewCard'
import { dayLabel, withWeekdays } from '../../time'
import { Button, Card, Check, Empty, Field, Pill, Skeleton } from '../../ui'
import { post } from './BulkSheet'
import { AREA_LOOK, CONFIDENCE_TONE } from './ReviewCard'

/** Loading, a failed read and nothing-to-show, for a list from the server. Reloads when `version` changes. */
export function useList(path, version) {
  const list = usePolling(path, 30000)
  const { reload } = list
  useEffect(() => { if (version) reload() }, [version, reload])
  const data = list.data && !list.data.unavailable?.length ? list.data : null
  const failed = list.error || (list.data?.unavailable?.length ? 'TravelNet did not answer' : null)
  const state = data ? null : failed
    ? <Card><p className="tn-ask-text">Could not load this: {failed}</p><Button kind="tinted" onClick={reload}>Try again</Button></Card>
    : <Card><Skeleton /><Skeleton width="70%" /></Card>
  return { data, state, reload }
}

const EmptyCard = ({ empty }) => <Card><Empty title={empty.title}>{empty.text}</Empty></Card>

export function Groups({ version, focusKey, onData, onBulk, onShow }) {
  const { data, state } = useList('/api/v1/review/groups', version)
  useEffect(() => { onData(data?.groups || []) }, [data, onData])
  if (state) return state
  if (data.groups.length === 0) return <EmptyCard empty={data.empty} />
  return (
    <>
      <p className="tn-foot">Cards that look alike, biggest money first. {data.note}</p>
      {data.groups.map((g) => (
        <div key={g.key} className={g.key === focusKey ? 'tn-focus' : undefined} data-card={g.key}>
          <Card>
            <div className="tn-ask">
              <h2 className="tn-ask-title">{g.title}</h2>
              {g.stake && <div className="tn-ask-why tn-tone-orange">{g.stake} at stake</div>}
              {g.cause && <p className="tn-ask-text"><b>Likely cause:</b> {g.cause}</p>}
              {g.truncated && <p className="tn-ask-text">Only the first {g.item_ids.length} can be applied at once.</p>}
              {g.examples.map((e, i) => <p key={i} className="tn-ask-text">• {withWeekdays(e)}</p>)}
              {g.more > 0 && <p className="tn-ask-text">…and {g.more} more</p>}
              {g.suggestion
                ? <p className="tn-ask-text"><b>Suggested:</b> {withWeekdays(g.suggestion.reason)} <Pill tone={CONFIDENCE_TONE[g.suggestion.confidence]}>{g.suggestion.confidence_label}</Pill></p>
                : <p className="tn-ask-text">No known pattern fits these, so nothing is suggested.</p>}
              <div className="tn-actions">
                {g.actions.map((a) => (
                  <button key={a.id} type="button" className={`tn-btn ${a.suggested ? 'tn-btn-filled tn-wide' : 'tn-btn-tinted'}`}
                          onClick={() => onBulk({ ids: g.item_ids, action: a.id, params: a.suggested ? g.suggestion.params : {} })}>
                    {a.suggested ? `✓ ${a.label}: review and apply to ${g.item_ids.length}` : a.label}
                  </button>
                ))}
                <Button kind="plain" onClick={() => onShow(g)}>Show the cards</Button>
              </div>
            </div>
          </Card>
        </div>
      ))}
    </>
  )
}

export function Recent({ area, version, onUndo }) {
  const [limit, setLimit] = useState(20)
  const { data, state } = useList(`/api/v1/review/recent?area=${area}&limit=${limit}`, version)
  if (state) return state
  if (data.items.length === 0) return <EmptyCard empty={data.empty} />
  return (
    <Card>
      {data.items.map((e) => (
        <div key={e.key} className="tn-item">
          <div className="tn-ask-top">
            <Pill tone={AREA_LOOK[e.area]?.tone}>{e.area_label}</Pill>
            <span className="tn-foot">{e.at && <Time value={e.at} />}</span>
          </div>
          <p className="tn-ask-title">{withWeekdays(e.title)}</p>
          <p className="tn-ask-text">{e.what}{e.note ? ` · ${e.note}` : ''}</p>
          {e.can_undo && <Button kind="plain" onClick={() => onUndo(e)}>{e.undo_label}</Button>}
        </div>
      ))}
      {data.more && <Button kind="tinted" onClick={() => setLimit((n) => n + 20)}>Show more</Button>}
    </Card>
  )
}

export function AutoHandled({ version, onUndo }) {
  const [days, setDays] = useState(7)
  const { data, state } = useList(`/api/v1/review/auto?days=${days}`, version)
  return (
    <>
      <div className="tn-toolbar">
        <Field label="Closed without you in the last" as="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d === 1 ? 'day' : `${d} days`}</option>)}
        </Field>
      </div>
      {state || (data.items.length === 0 ? <EmptyCard empty={data.empty} /> : (
        <Card>
          {data.items.map((r) => (
            <div key={r.key} className="tn-item">
              <p className="tn-ask-title">{withWeekdays(r.headline)}</p>
              <p className="tn-ask-text">{r.text} · {r.at && <Time value={r.at} />}{r.stake ? ` · ${r.stake}` : ''}</p>
              {r.undo_post && <Button kind="plain" onClick={() => onUndo(r)}>Undo</Button>}
            </div>
          ))}
        </Card>
      ))}
    </>
  )
}

export function Rules({ version, onChanged, onError }) {
  const { data, state, reload } = useList('/api/v1/review/rules', version)
  const [busy, setBusy] = useState(null)
  if (state) return state
  if (data.rules.length === 0) return <EmptyCard empty={data.empty} />
  const change = async (rule, action) => {
    setBusy(rule.id)
    try {
      const r = await post(action.post, action.body)
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      await reload()
      onChanged()
    } catch (e) {
      onError(e.message)
    } finally {
      setBusy(null)
    }
  }
  return data.rules.map((r) => (
    <Card key={r.id} title={r.name} aside={<Pill tone={r.enabled ? 'green' : 'gray'}>{r.enabled ? 'On' : 'Off'}</Pill>}>
      <div className="tn-ask">
        {r.description && <p className="tn-ask-text">{r.description}</p>}
        {r.merchant && <p className="tn-ask-text">Only for “{r.merchant}”.</p>}
        <p className="tn-ask-text">{r.hits}{r.last_hit_at ? `, last ${dayLabel(r.last_hit_at)}` : ''} · {r.cap}</p>
        <div className="tn-actions">
          <Button kind="tinted" disabled={busy === r.id} onClick={() => change(r, r.toggle)}>{r.toggle.label}</Button>
          <Button kind="plain" disabled={busy === r.id} onClick={() => change(r, r.cap_action)}>{r.cap_action.label}</Button>
        </div>
      </div>
    </Card>
  ))
}

/** "Always do this?", after the same decision has been made by hand several times. Nothing is made unless asked. */
export function RuleOffer({ offer, onDone, onError }) {
  const [name, setName] = useState(offer.name || '')
  const [merchantOnly, setMerchantOnly] = useState(false)
  const [capped, setCapped] = useState(true)
  const [cap, setCap] = useState(String(offer.max_severity ?? 50))
  const [applyNow, setApplyNow] = useState(false)
  const [busy, setBusy] = useState(false)
  const create = async () => {
    setBusy(true)
    try {
      const r = await post('/api/review-queue/rules', ruleBody(offer, { name, merchantOnly, cap, noCap: !capped, applyNow }))
      if (r.error || r.detail) throw new Error(r.error || r.detail)
      onDone(`Rule made${r.applied ? `; handled ${r.applied} open card${r.applied === 1 ? '' : 's'} now` : ''}`)
    } catch (e) {
      setBusy(false)
      onError(e.message)
    }
  }
  return (
    <Card tone="orange" title="Make a rule?">
      <div className="tn-ask">
        <p className="tn-ask-title">{offerLine(offer)}</p>
        {offer.description && <p className="tn-ask-text">{offer.description}</p>}
        <Field label="Rule name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <Check label="Only up to a money limit" checked={capped} onChange={setCapped} />
        {capped && <Field label="Limit at stake (£)" type="number" min="0" value={cap} onChange={(e) => setCap(e.target.value)} />}
        {offer.merchant && <Check label={`Only for “${offer.merchant}”`} checked={merchantOnly} onChange={setMerchantOnly} />}
        {offer.would_cover > 0 && <Check label={`Also handle the ${offer.would_cover} open now`} checked={applyNow} onChange={setApplyNow} />}
        <div className="tn-actions">
          <Button disabled={busy} onClick={create}>Create rule</Button>
          <Button kind="plain" disabled={busy} onClick={() => onDone()}>Not now</Button>
        </div>
        <p className="tn-cmp-note">A rule never edits anything, and you can switch it off at any time.</p>
      </div>
    </Card>
  )
}
