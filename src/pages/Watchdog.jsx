import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Time } from '../components/Time'
import { usePolling } from '../hooks/usePolling'
import { useServiceLinks } from '../links'
import { Bar, Button, Card, Empty, Fold, Pill, Row, Screen, Skeleton, StatusLine, STATUS_TONE, Toggles } from '../ui'
import LogCard from './watchdog/LogCard'
import Trend from './watchdog/Trend'

const SHOWN = 5
const tone = (status) => STATUS_TONE[status] || 'gray'

const Facts = ({ rows }) => (
  <dl className="tn-facts">
    {rows.map((r) => (
      <div key={r.key}>
        <dt>{r.label}</dt>
        <dd className={r.status && r.status !== 'ok' ? `tn-tone-text tn-tone-${tone(r.status)}` : undefined}>{r.value}</dd>
      </div>
    ))}
  </dl>
)

function Check({ check }) {
  return (
    <div className="tn-item">
      <div className="tn-bar-label">
        <span>{check.label}</span>
        <span className="tn-check-now">{check.uptime && <small>{check.uptime}</small>}<Pill tone={tone(check.status)}>{check.status_label}</Pill></span>
      </div>
      {check.cells.length > 0 && (
        <div className="tn-uptime" role="img" aria-label={`${check.label}: ${check.uptime || 'no history'}`}>
          {check.cells.map((c, i) => <span key={i} className={`tn-uptime-${c}`} />)}
        </div>
      )}
      {check.detail && <p className="tn-foot">{check.detail}</p>}
    </div>
  )
}

function Incident({ incident }) {
  return (
    <div className="tn-item">
      <p className="tn-headline">{incident.title}</p>
      <p className="tn-foot"><Time value={incident.started_at} /> · {incident.length}</p>
      {incident.facts.length > 0 && <p className="tn-foot">{incident.facts.join(' · ')}</p>}
      {incident.actions.map((a) => (
        <p key={`${a.at}-${a.text}`} className="tn-foot">Action: {a.text}, <Time value={a.at} dateless /></p>
      ))}
    </div>
  )
}

function Incidents({ incidents }) {
  const [filter, setFilter] = useState('all')
  const [all, setAll] = useState(false)
  const rows = incidents.items.filter((i) => filter === 'all' || i.signals.includes(filter))
  return (
    <Card title="Incidents" aside={incidents.open && <Pill tone="red">Open now</Pill>}>
      <p className="tn-foot">{incidents.summary}</p>
      {incidents.open && <Incident incident={incidents.open} />}
      {incidents.filters.length > 2 && (
        <Toggles label="Which incidents" on={new Set([filter])} onToggle={(k) => { setFilter(k); setAll(false) }}
          options={incidents.filters.map((f) => ({ key: f.key, label: `${f.label} ${f.count}` }))} />
      )}
      {(all ? rows : rows.slice(0, SHOWN)).map((i) => <Incident key={i.key} incident={i} />)}
      {rows.length > SHOWN && <Button kind="plain" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</Button>}
    </Card>
  )
}

function Page({ data, hours, setHours }) {
  const v = data.verdict
  return (
    <>
      <Card title={v.title} tone={tone(v.status)}>
        <p>{v.text}</p>
        {data.missing && <p className="tn-foot">{data.missing}</p>}
        <p className="tn-foot">
          {data.checked_at && <>Last check <Time value={data.checked_at} precision="second" /></>}
          {v.state !== 'live' && data.heartbeat_at && <> · Last heard by TravelNet <Time value={data.heartbeat_at} precision="second" /></>}
        </p>
      </Card>
      {data.checks.length === 0
        ? <Card><Empty title="Nothing to show">There is no answer from the Watchdog and no saved one.</Empty></Card>
        : (
          <div className={data.saved_at ? 'tn-page tn-saved' : 'tn-page'}>
            {data.saved_at && <StatusLine tone="gray"><span>Everything below is the last saved answer, from <Time value={data.saved_at} />. “Ago” counts from then.</span></StatusLine>}
            <div className="tn-grid">
              <Card title="Checks">
                <Toggles label="How far back" on={new Set([hours])} onToggle={setHours}
                  options={data.ranges.map((r) => ({ key: r.hours, label: r.label }))} />
                {data.checks.map((c) => <Check key={c.key} check={c} />)}
                <p className="tn-foot">{data.cell_text}</p>
              </Card>
              <div className="tn-stack">
                {data.host && (
                  <Card title="The TravelNet Pi, seen from outside" aside={<Pill tone={data.host.problems.length ? 'orange' : 'green'}>{data.host.problems.length ? 'Needs a look' : 'Healthy'}</Pill>}>
                    {data.host.problems.map((p) => <p key={p} className="tn-foot">{p}</p>)}
                    <div className="tn-bars">
                      {data.host.figures.filter((f) => f.value).map((f) => (
                        <Bar key={f.key} label={f.label} value={f.value} share={f.share || 0} tone={f.status === 'ok' ? 'blue' : tone(f.status)} />
                      ))}
                    </div>
                    {data.host.trend && <Trend trend={data.host.trend} />}
                    <p className="tn-foot">{data.host.read}</p>
                  </Card>
                )}
                <Card title="New data">
                  <p className="tn-foot">How old the newest record is, against how old it may get.</p>
                  <div className="tn-bars">
                    {data.data.map((s) => (
                      <Bar key={s.key} label={s.label} value={s.limit ? `${s.value}, ${s.limit}` : s.value} share={s.share || 0}
                        tone={s.status === 'ok' ? 'blue' : tone(s.status)} />
                    ))}
                  </div>
                  {data.data.length === 0 && <p className="tn-foot">Not read yet.</p>}
                </Card>
                {data.certificates.length > 0 && (
                  <Card title="Certificates">
                    <Facts rows={data.certificates.map((c) => ({ key: c.name, label: c.name, value: c.text, status: c.status }))} />
                  </Card>
                )}
              </div>
            </div>
            <div className="tn-grid">
              <Incidents incidents={data.incidents} />
              <Card title="What it did by itself">
                {data.recovery.map((r) => (
                  <div key={r.key} className="tn-item">
                    <p className="tn-status-line"><span className={`tn-dot tn-tone-${tone(r.status)}`} />{r.label}</p>
                    <p>{r.text}</p>
                  </div>
                ))}
              </Card>
            </div>
            <Card title="More">
              {data.own && <Fold label="The Watchdog’s own computer"><Facts rows={data.own} /></Fold>}
              {data.history && (
                <Fold label="Buttons and pauses">
                  {data.history.length === 0 && <p>Nothing recorded.</p>}
                  {data.history.map((h) => (
                    <div key={`${h.at}-${h.text}`} className="tn-item">
                      <p className="tn-headline">{h.text}{h.result && `: ${h.result.toLowerCase()}`}{h.count > 1 && `, ${h.count} times`}</p>
                      <p>{h.who} · {h.count > 1 && <><Time value={h.first_at} /> to </>}<Time value={h.at} /></p>
                    </div>
                  ))}
                </Fold>
              )}
              {data.settings && <Fold label="Settings"><Facts rows={data.settings} /></Fold>}
            </Card>
          </div>
        )}
    </>
  )
}

/**
 * The Watchdog, to read only: the server writes the verdict and every sentence (watchdog_page.py), and keeps the last
 * good answer for when the Watchdog cannot be read. Its buttons are only on its own site.
 */
export default function Watchdog() {
  const [hours, setHours] = useState(24)
  const { data, error } = usePolling(`/api/v1/system/watchdog?hours=${hours}`, 30000)
  const links = useServiceLinks()
  return (
    <Screen title="Watchdog">
      <div className="tn-page">
        <p className="tn-foot"><Link to="/system">System</Link></p>
        {error && <StatusLine tone="red">Could not load: {error}</StatusLine>}
        {!data && !error && <Card><Skeleton /><Skeleton width="70%" /></Card>}
        {data && <Page data={data} hours={hours} setHours={setHours} />}
        <LogCard />
        {links.watchdog && (
          <div className="tn-card tn-rows">
            <Row icon="shield" tone="gray" title="Open the Watchdog’s own site" sub="Its buttons are only there. Needs Tailscale." href={links.watchdog} />
          </div>
        )}
      </div>
    </Screen>
  )
}
