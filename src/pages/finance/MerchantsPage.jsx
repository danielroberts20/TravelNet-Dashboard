import { useState } from 'react'
import { usePolling } from '../../hooks/usePolling'
import { Button, Card, Row, Sheet } from '../../ui'
import CombineSheet from './CombineSheet'
import { FinanceScreen, send, useNotice, usePlaces } from './FinanceScreen'
import NameSheet from './NameSheet'

/**
 * Combined merchants, name rules and the merchants that most need a name. Removing a rule undoes the names it applied (names set by hand on a
 * single transaction stay). "Run rules now" names any new matching transactions; it also runs after every categorise.
 */
export default function MerchantsPage() {
  const page = usePolling('/api/v1/finance/merchants', 120000)
  const places = usePlaces()
  const [notice, say] = useNotice()
  const [tx, setTx] = useState(null)             // the transaction being named
  const [rule, setRule] = useState(null)         // the rule that is open
  const [group, setGroup] = useState(null)       // the combined merchant that is open, {} for a new one
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [suggestions, setSuggestions] = useState({})
  const data = page.data
  const unnamed = data?.unnamed || []

  const run = async (path, method, body, message) => {
    setBusy(true)
    try {
      say(message(await send(path, method, body)))
      setRule(null)
      await page.reload()
    } catch (e) {
      setRule(null)
      say(`Not done: ${e.message}`, { warn: true })
    } finally {
      setBusy(false)
    }
  }

  const suggest = async () => {
    setAsking(true)
    try {
      const r = await send('/api/trevor/propose-names', 'POST', {
        merchants: unnamed.slice(0, 12).map((m) => ({ name: m.name, n: m.count, amount: m.amount, currency: m.currency })),
      })
      setSuggestions(r.proposals || {})
      say(r.paused ? 'Trevor insights are paused' : 'Suggestions are under each merchant', { warn: r.paused })
    } catch (e) {
      say(`No suggestions: ${e.message}`, { warn: true })
    } finally {
      setAsking(false)
    }
  }

  return (
    <FinanceScreen data={data} error={page.error}>
      {data && (
        <>
          <Card title="Combined merchants">
            <p className="tn-foot">One shop written in different ways, counted as one.</p>
            <div className="tn-actions">
              <Button kind="tinted" onClick={() => setGroup({})}>Combine merchants</Button>
            </div>
            {data.groups?.length > 0 && (
              <div className="tn-rows tn-wrap">
                {data.groups.map((g) => (
                  <Row key={g.id} title={g.name} sub={g.sub} value={g.total} onClick={() => setGroup(g)} />
                ))}
              </div>
            )}
          </Card>

          <Card title="Merchants worth naming">
            <p className="tn-foot">Seen at least twice, with no name yet. Most frequent first.</p>
            {unnamed.length > 0 && (
              <div className="tn-actions">
                <Button kind="tinted" tone="trevor" disabled={asking} onClick={suggest}>
                  {asking ? 'Asking Trevor…' : 'Suggest names with Trevor'}
                </Button>
              </div>
            )}
            <div className="tn-rows tn-wrap">
              {unnamed.length === 0 && <p className="tn-foot">Every repeat merchant has a name.</p>}
              {unnamed.map((m) => (
                <div key={m.name}>
                  <Row title={m.name} sub={`${m.count} times`} value={m.total} onClick={() => setTx(m.tx)} />
                  {suggestions[m.name] && (
                    <div className="tn-trevor-box tn-tone-trevor tn-suggest">
                      <Button kind="tinted" tone="trevor" disabled={busy}
                        onClick={() => run('/api/finance/aliases', 'POST', { id: m.tx.id, source: m.tx.source,
                          currency: m.tx.currency, friendly_name: suggestions[m.name].friendly_name, apply: true },
                        (r) => `Rule saved: ${r.applied} named` + (r.flagged ? `, ${r.flagged} flagged for review` : ''))}>
                        Save as “{suggestions[m.name].friendly_name}”
                      </Button>
                      {suggestions[m.name].why && <p className="tn-foot">{suggestions[m.name].why}</p>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card title="Name rules">
            <p className="tn-foot">
              A rule matches the same merchant at a similar amount. An amount far from the usual one is flagged for
              review, not named.
            </p>
            <div className="tn-actions">
              <Button kind="tinted" disabled={busy}
                onClick={() => run('/api/finance/aliases/apply', 'POST', null, (r) => `${r.applied} named, ${r.flagged} flagged`)}>
                Run rules now
              </Button>
            </div>
            <div className="tn-rows tn-wrap">
              {data.rules.length === 0 && <p className="tn-foot">No rules yet. Name a transaction to make one.</p>}
              {data.rules.map((r) => (
                <Row key={r.id} title={r.name || r.merchant} value={r.applied_text}
                  sub={[r.merchant, `usually ${r.usual}`, [r.place, r.sub_place].filter(Boolean).join(', ')]
                    .filter(Boolean).join(' · ')}
                  onClick={() => { setRemoving(false); setRule(r) }} />
              ))}
            </div>
          </Card>
        </>
      )}

      {tx && <NameSheet tx={tx} places={places} onClose={() => setTx(null)}
        onSaved={(message) => { setTx(null); say(message); page.reload() }} />}
      {group && <CombineSheet group={group.id ? group : null} onClose={() => setGroup(null)}
        onSaved={(message) => { setGroup(null); say(message); page.reload() }} />}
      {rule && (
        <Sheet title="Name rule" onClose={() => setRule(null)}>
          <dl className="tn-facts">
            <div><dt>Merchant</dt><dd>{rule.merchant}</dd></div>
            <div><dt>Name</dt><dd>{rule.name || 'None'}</dd></div>
            <div><dt>Usual amount</dt><dd>{rule.usual}</dd></div>
            <div><dt>Place</dt><dd>{[rule.place, rule.sub_place].filter(Boolean).join(', ') || 'None'}</dd></div>
            <div><dt>Transactions named</dt><dd>{rule.applied}</dd></div>
          </dl>
          {removing && <p className="tn-note">{rule.confirm}</p>}
          <div className="tn-actions">
            {!removing && <Button kind="danger" onClick={() => setRemoving(true)}>Remove rule</Button>}
            {removing && (
              <>
                <Button kind="danger" disabled={busy}
                  onClick={() => run(`/api/finance/aliases/${rule.id}`, 'DELETE', null,
                    (x) => `Rule removed, ${x.removed_annotations} names undone`)}>
                  Yes, remove it
                </Button>
                <Button kind="plain" onClick={() => setRemoving(false)}>Keep it</Button>
              </>
            )}
          </div>
        </Sheet>
      )}
      {notice}
    </FinanceScreen>
  )
}
