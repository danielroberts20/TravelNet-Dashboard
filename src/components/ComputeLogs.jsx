import { useState, useEffect, useRef } from 'react'
import { apiJson } from '../api'
import { useTime } from '../contexts/TimeContext'
import { relabelLogLine, formatTime } from '../time'

// The compute PC's logs, as TravelNet collected them (GET /api/compute/logs). While the PC is off this shows what was
// kept from earlier sessions; looking never wakes it.
const LIVE_MS = 1000      // while TravelNet is following the PC
const IDLE_MS = 5000      // while the PC is off
const PAGE = 1000         // lines per request
const KEEP = 5000         // lines held in the page

const SOURCE_COLORS = { training: '#38bdf8', guard: '#f0b83d', pc: '#6b7a99' }
const OTHER_COLOR = '#34c47c'   // the containers, under their own names

export default function ComputeLogs() {
  const { mode, transitions } = useTime()
  const [lines, setLines] = useState([])
  const [status, setStatus] = useState(null)        // { connected, last_seen, last_wake }
  const [error, setError] = useState(null)
  const [autoScroll, setAutoScroll] = useState(true)
  const [source, setSource] = useState('all')
  const outputRef = useRef(null)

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
            if (replace || data.lines.length) {
              setLines(prev => (replace ? data.lines : [...prev, ...data.lines]).slice(-KEEP))
            }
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

  useEffect(() => {
    if (autoScroll && outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight
  }, [lines, source, autoScroll])

  const sources = [...new Set(lines.map(l => l.s))].sort()
  const visible = source === 'all' ? lines : lines.filter(l => l.s === source)
  const seen = status?.last_seen ? formatTime(status.last_seen, mode, transitions) : null
  const wokenFor = status?.last_wake?.source

  return (
    <>
      <div className="log-toolbar">
        {sources.length > 0 && (
          <div className="level-filter">
            {['all', ...sources].map(s => (
              <button key={s} className={'level-btn' + (source === s ? ' active' : '')} onClick={() => setSource(s)}>
                {s === 'all' ? 'All' : s}
              </button>
            ))}
          </div>
        )}
        <div className="log-controls">
          <span>
            <span className={'status-dot ' + (error ? 'error' : status?.connected ? 'connected' : 'disconnected')} />
            <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--text-dim)' }}>
              {error ? error
                : !status ? 'Loading…'
                : status.connected ? 'Live'
                : `PC off or not reachable${seen ? ` · last connected ${seen}` : ''}${wokenFor ? ` · last woken by ${wokenFor}` : ''}`}
            </span>
          </span>
          <button
            className="btn btn-ghost"
            style={{ color: autoScroll ? undefined : 'var(--yellow)' }}
            onClick={() => setAutoScroll(v => !v)}
          >{autoScroll ? '↓ Auto-scroll' : '⏸ Paused'}</button>
        </div>
      </div>

      <div className="log-output" ref={outputRef}>
        {visible.length === 0
          ? <span style={{ color: 'var(--text-dim)' }}>(no PC log lines kept yet)</span>
          : visible.map(l => (
              <span key={l.n} className="log-line">
                {relabelLogLine(l.t, mode, transitions)}{' | '}
                <span style={{ color: SOURCE_COLORS[l.s] ?? OTHER_COLOR }}>{l.s}</span>
                {' | '}{l.l}
              </span>
            ))}
      </div>
    </>
  )
}
