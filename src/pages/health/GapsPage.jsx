import { useState } from 'react'
import { apiJson } from '../../api'
import { Time } from '../../components/Time'
import { usePolling } from '../../hooks/usePolling'
import { Button, Card, Pill, Toggles } from '../../ui'
import HealthScreen from './HealthScreen'

async function post(path) {
  const r = await apiJson(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  if (r.error || r.detail) throw new Error(r.error || r.detail)
}

/**
 * Holes in the health data, with the actions TravelNet offers: check off a manual export, mark one lost, recover from
 * the phone. It stays here until System, Data health takes every source in one list.
 */
export default function GapsPage() {
  const { data, error, reload } = usePolling('/api/v1/health/gaps', 60000)
  const job = usePolling('/api/v1/health/recover', 300000)
  const [filter, setFilter] = useState('attention')
  const [busy, setBusy] = useState(null)
  const [notice, setNotice] = useState(null)
  const recoverPost = job.data?.post
  const unread = data?.unavailable.includes('gaps')
  const rows = (data?.gaps || []).filter((g) => filter === 'all' || g.group === filter)

  const act = async (id, path, done) => {
    setBusy(id)
    setNotice(null)
    try {
      await post(path)
      setNotice({ text: done })
      await reload()
    } catch (e) {
      setNotice({ text: `Not saved: ${e.message}`, warn: true })
    } finally {
      setBusy(null)
    }
  }

  return (
    <HealthScreen data={data} error={error}>
      {data && (
        <>
          <Card title="Coverage and gaps">
            <p className="tn-foot">{data.help}</p>
            <div className="tn-actions">
              <Button kind="tinted" disabled={!recoverPost || busy === 'recover'}
                onClick={() => act('recover', recoverPost, 'Recovery started: follow it on the Schedule page')}>
                Recover from phone
              </Button>
            </div>
            {job.data && !recoverPost && <p className="tn-foot">The recovery job could not be found.</p>}
          </Card>
          <Toggles label="Which gaps" on={new Set([filter])} onToggle={setFilter}
            options={data.filters.map((f) => ({ key: f.key, label: `${f.label} ${f.count}` }))} />
          <Card>
            {unread ? <p className="tn-foot">The gaps could not be read from TravelNet.</p>
              : rows.length === 0 && <p className="tn-foot">Nothing here.</p>}
            {rows.map((g) => (
              <div key={g.id} className="tn-item">
                <p className="tn-headline">{g.metrics}</p>
                <p className="tn-badges">
                  <Pill tone={g.tone}>{g.status_label}</Pill> {g.critical && <Pill tone="red">Critical</Pill>}
                </p>
                <p className="tn-foot">
                  <Time value={g.started_at} />{g.ended_at ? <> to <Time value={g.ended_at} /></> : ', still going'}
                </p>
                {g.export_from && <p className="tn-foot">Export <Time value={g.export_from} /> to <Time value={g.export_to} /></p>}
                {g.notes.length > 0 && <p className="tn-foot">{g.notes.join(' · ')}</p>}
                {(g.mark_exported || g.dismiss) && (
                  <div className="tn-actions">
                    {g.mark_exported && <Button kind="tinted" disabled={busy === g.id} onClick={() => act(g.id, g.mark_exported, 'Marked exported')}>Mark exported</Button>}
                    {g.dismiss && <Button kind="plain" disabled={busy === g.id} onClick={() => act(g.id, g.dismiss, 'Marked unrecoverable')}>Can&rsquo;t recover</Button>}
                  </div>
                )}
              </div>
            ))}
          </Card>
          {notice && (
            <div className={`tn-bar-fixed${notice.warn ? ' tn-bar-warn' : ''}`} role="status">
              <span>{notice.text}</span>
              <Button kind="plain" onClick={() => setNotice(null)}>Close</Button>
            </div>
          )}
        </>
      )}
    </HealthScreen>
  )
}
