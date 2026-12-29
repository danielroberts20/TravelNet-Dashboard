import { useEffect, useState } from 'react'
import { usePolling } from '../../hooks/usePolling'
import { dayLabel } from '../../time'
import { Button, Card, Field, Fold, Pill, Row, Sheet, STATUS_TONE } from '../../ui'
import { Time } from '../../components/Time'
import { FinanceScreen, useNotice, usePlaces } from './FinanceScreen'
import NameSheet from './NameSheet'
import NoteEditor from './NoteEditor'

const NONE = { source: '', currency: '', category: '', named: '' }

/** Every transaction: search, filter, and tap one to name it, place it or note what it was for. */
export default function TransactionsPage() {
  const [q, setQ] = useState('')
  const [asked, setAsked] = useState('')
  const [filters, setFilters] = useState(NONE)
  const [offset, setOffset] = useState(0)

  // Typing in the search box waits a moment so each keystroke is not a request.
  useEffect(() => {
    const id = setTimeout(() => { setAsked(q); setOffset(0) }, 300)
    return () => clearTimeout(id)
  }, [q])

  const params = new URLSearchParams({ limit: 50, offset })
  Object.entries({ q: asked, ...filters }).forEach(([k, v]) => v && params.set(k, v))
  const page = usePolling(`/api/v1/finance/transactions?${params}`, 60000)
  const places = usePlaces()
  const [notice, say] = useNotice()
  const [tx, setTx] = useState(null)           // the transaction being edited
  const [note, setNote] = useState(null)       // the spend note being edited
  const data = page.data
  const on = Object.values(filters).filter(Boolean).length
  const unsettled = data?.notes.filter((n) => n.status !== 'ok').length || 0

  const saved = (message) => { setTx(null); setNote(null); say(message); page.reload() }

  return (
    <FinanceScreen data={data} error={page.error}>
      {data && (
        <>
          <Card>
            <Field label="Search" type="search" value={q} placeholder="Merchant, name or note"
              onChange={(e) => setQ(e.target.value)} />
            <Fold label="Filters" note={on ? `${on} on` : null}>
              <div className="tn-fields">
                {data.filters.map((f) => (
                  <Field key={f.key} label={f.label} as="select" value={filters[f.key]}
                    onChange={(e) => { setFilters((v) => ({ ...v, [f.key]: e.target.value })); setOffset(0) }}>
                    {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Field>
                ))}
              </div>
              {on > 0 && <Button kind="plain" onClick={() => { setFilters(NONE); setOffset(0) }}>Clear filters</Button>}
            </Fold>
          </Card>

          {data.notes.length > 0 && (
            <Card title="Spend notes" aside={unsettled > 0 && <Pill tone="orange">{unsettled} not matched</Pill>}>
              <Fold label={`Latest ${data.notes.length}`}>
                <div className="tn-rows tn-wrap">
                  {data.notes.map((n) => (
                    <Row key={n.id} title={n.text} value={n.amount} onClick={() => setNote(n)}
                      sub={<>
                        {[n.merchant, n.bank].filter(Boolean).join(' · ')}{n.noted_at && <> · <Time value={n.noted_at} /></>}
                        {' '}<Pill tone={STATUS_TONE[n.status]}>{n.status_label}</Pill>
                      </>} />
                  ))}
                </div>
              </Fold>
            </Card>
          )}

          <Card>
            <div className="tn-rows tn-wrap">
              {data.items.length === 0 && <p className="tn-foot">No transactions match.</p>}
              {data.items.map((t) => (
                <Row key={t.key} title={t.title} onClick={() => setTx(t.edit)}
                  value={<span className={t.incoming ? 'tn-money tn-tone-green' : 'tn-money'}>
                    {t.amount}{t.sterling && <small>{t.sterling}</small>}
                  </span>}
                  sub={<>
                    {[t.day && dayLabel(t.day), t.category && [t.category, t.sub_category].filter(Boolean).join(', ')]
                      .filter(Boolean).join(' · ')}
                    {!t.category && <> <Pill tone="orange">No category</Pill></>}
                    {t.place && <span className="tn-cell-note">
                      {[t.place, t.sub_place].filter(Boolean).join(', ')}{t.by_rule && ' · named by a rule'}
                    </span>}
                    {t.original && <span className="tn-cell-note">Bank calls it {t.original}</span>}
                    {t.note && <span className="tn-quote">“{t.note}”</span>}
                  </>} />
              ))}
            </div>
          </Card>

          <div className="tn-pager">
            <Button kind="tinted" disabled={data.newer_offset == null} onClick={() => setOffset(data.newer_offset)}>Newer</Button>
            <span className="tn-foot">{data.range_text}</span>
            <Button kind="tinted" disabled={data.older_offset == null} onClick={() => setOffset(data.older_offset)}>Older</Button>
          </div>
        </>
      )}

      {tx && <NameSheet key={`${tx.source}|${tx.currency}|${tx.id}`} tx={tx} places={places} onClose={() => setTx(null)} onSaved={saved} />}
      {note && (
        <Sheet title="Spend note" onClose={() => setNote(null)}>
          <p className="tn-foot">{note.why}</p>
          <NoteEditor noteId={note.id} text={note.text} onSaved={saved} />
          {note.hint && <p className="tn-note">{note.hint}</p>}
        </Sheet>
      )}
      {notice}
    </FinanceScreen>
  )
}
