import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { usePolling } from '../../hooks/usePolling'
import { Card, Fold, Icon, Pill, Screen, Skeleton, StatusLine, Toggles } from '../../ui'
import { BackLink, tone } from './common'
import { BankDetail, HealthDetail, UploadsDetail } from './dataDetails'
import GapsDetail from './GapsDetail'
import LocationDetail, { UnnamedDetail } from './LocationDetail'

const DETAILS = {
  location: LocationDetail, unnamed: UnnamedDetail, health: HealthDetail, gaps: GapsDetail, bank: BankDetail,
  uploads: UploadsDetail,
}

/** One source. Its detail is only asked for once the row has been opened. */
function Source({ row, startOpen, onChange }) {
  const [open, setOpen] = useState(startOpen)
  const Detail = DETAILS[row.detail]
  return (
    <details className="tn-source" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="tn-row-main">
          <span className="tn-source-name">{row.name}</span>
          <span className="tn-row-sub">{[row.problem || row.note, row.arrived].filter(Boolean).join(' · ')}</span>
        </span>
        <Pill tone={tone(row.status)}>{row.status_label}</Pill>
        <Icon name="chevron" size={16} className="tn-chevron" />
      </summary>
      <div className="tn-source-body">
        {row.problem && row.note && <p className="tn-foot">{row.note}</p>}
        {row.todo && (row.todo.link
          ? <p className="tn-foot"><Link to={row.todo.link}>{row.todo.text}</Link></p>
          : <p className="tn-foot">{row.todo.text}</p>)}
        {open && Detail && <Detail onChange={onChange} />}
        {!row.todo && !Detail && !(row.problem && row.note) && <p className="tn-foot">Nothing to do.</p>}
      </div>
    </details>
  )
}

/** Is my data arriving and complete: every source in one list, worst first (the order comes from the server). */
export default function DataHealth() {
  const { data, error, reload } = usePolling('/api/v1/data-health', 60000)
  const [search, setSearch] = useSearchParams()
  const opened = search.get('open')
  const area = data?.areas.find((a) => a.key === search.get('area')) || data?.areas[0]
  const shown = (r) => area.key === 'all' || r.area === area.key
  const rows = data ? data.rows.filter(shown) : []
  const waiting = data ? data.waiting.filter(shown) : []
  const list = (
    <div className="tn-sources">
      {rows.map((r) => <Source key={r.key} row={r} startOpen={r.key === opened} onChange={reload} />)}
    </div>
  )
  return (
    <Screen title="Data health" subtitle="Is my data arriving and complete?">
      <div className="tn-page">
        <BackLink />
        {error ? <StatusLine tone="red">Could not load: {error}</StatusLine>
          : area ? <StatusLine tone={tone(area.verdict.status)}>{area.verdict.text}</StatusLine>
            : <StatusLine tone="gray">Loading…</StatusLine>}
        {!data && !error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
        {data && (
          <>
            <Toggles label="Which area" options={data.areas} on={new Set([area.key])}
              onToggle={(key) => setSearch(key === 'all' ? {} : { area: key }, { replace: true })} />
            {area.verdict.status === 'ok'
              ? (
                <Card>
                  <Fold key={opened || 'quiet'} label={`All ${rows.length} sources`} open={rows.some((r) => r.key === opened)}>
                    {list}
                  </Fold>
                </Card>
              )
              : <Card>{list}</Card>}
            {waiting.length > 0 && (
              <Card title="Waiting in Review">
                {waiting.map((w) => <p key={w.key} className="tn-foot"><Link to={w.link}>{w.text}</Link></p>)}
              </Card>
            )}
          </>
        )}
      </div>
    </Screen>
  )
}
