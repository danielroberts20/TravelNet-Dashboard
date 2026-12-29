import { useEffect, useRef, useState } from 'react'
import { apiJson } from '../../api'
import { useTime } from '../../contexts/TimeContext'
import { formatTime, relabelLogLine } from '../../time'
import { Card, Check, Chips, Pill } from '../../ui'

// The compute PC's logs, as TravelNet collected them (GET /api/compute/logs). While the PC is off this shows what was
// kept from earlier sessions; looking never wakes it.
const LIVE_MS = 1000      // while TravelNet is following the PC
const IDLE_MS = 5000      // while the PC is off
const PAGE = 1000         // lines per request
const KEEP = 5000         // lines held in the page
const SOURCE_TONES = { training: 'blue', guard: 'orange', pc: 'gray' }

export default function ComputeLogs() {
  const { mode, transitions } = useTime()
  const [lines, setLines] = useState([])
  const [status, setStatus] = useState(null)        // { connected, last_seen, last_wake }
  const [error, setError] = useState(null)
  const [follow, setFollow] = useState(true)
  const [source, setSource] = useState('All')
  const box = useRef(null)

  useEffect(() => {
    let stopped = false
    let timer = null
    let after = 0

    async function poll() {
      let wait = IDLE_MS
      if (!document.hidden) {
        try {
          const data = await apiJson(`/api/compute/logs?after=${after}&limit=${PAGE}`)
          if (stopped) return
          if (data.error || !Array.isArray(data.lines)) {
            setError(data.error || 'TravelNet sent no logs')
          } else {
            const replace = after === 0 || data.reset
            setError(null)
            setStatus(data)
            if (replace || data.lines.length) setLines((prev) => (replace ? data.lines : [...prev, ...data.lines]).slice(-KEEP))
            after = data.lines.length ? data.lines[data.lines.length - 1].n : data.latest
            wait = data.lines.length === PAGE ? 0 : data.connected ? LIVE_MS : IDLE_MS
          }
        } catch {
          if (stopped) return
          setError('Could not load the PC logs')
        }
      }
      timer = setTimeout(poll, wait)
    }

    poll()
    return () => { stopped = true; clearTimeout(timer) }
  }, [])

  const sources = [...new Set(lines.map((l) => l.s))].sort()
  const visible = source === 'All' ? lines : lines.filter((l) => l.s === source)
  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight }, [lines, source, follow])
  const seen = status?.last_seen ? formatTime(status.last_seen, mode, transitions) : null
  const wokenFor = status?.last_wake?.source

  return (
    <Card title="Compute PC log" aside={<Pill tone={error ? 'red' : status?.connected ? 'green' : 'gray'}>{error ? 'Error' : status?.connected ? 'Live' : status ? 'PC off' : 'Loading'}</Pill>}>
      <p className="tn-foot">As collected by TravelNet and kept for 7 days. Opening this never wakes the PC.</p>
      {error && <p className="tn-note tn-tone-red">{error}</p>}
      {!error && status && !status.connected && (
        <p className="tn-foot">The PC is off or not reachable{seen && `, last connected ${seen}`}{wokenFor && `, last woken by ${wokenFor}`}.</p>
      )}
      {sources.length > 0 && <Chips label="Which source" options={['All', ...sources]} value={source} onChange={setSource} />}
      <div className="tn-toolbar"><Check label="Follow" checked={follow} onChange={setFollow} /></div>
      <div ref={box} className="tn-log tn-log-wrap" tabIndex={0} role="log" aria-label="Compute PC log" aria-live="off">
        {visible.length === 0 && <div>No PC log lines kept yet.</div>}
        {visible.map((l) => (
          <div key={l.n}>
            {relabelLogLine(l.t, mode, transitions)} | <span className={`tn-tone-text tn-tone-${SOURCE_TONES[l.s] || 'green'}`}>{l.s}</span> | {l.l}
          </div>
        ))}
      </div>
    </Card>
  )
}
