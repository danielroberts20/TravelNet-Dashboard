import { useCallback, useEffect, useRef, useState } from 'react'
import { apiJson, openEventSource } from '../../api'
import { useTime } from '../../contexts/TimeContext'
import { DEMO } from '../../demo'
import { LEVELS, LEVEL_TONE, levelForLine, visibleLines } from '../../logLines'
import { relabelLogLine } from '../../time'
import { Button, Card, Check, Chips, Field, Pill, Skeleton } from '../../ui'
import ComputeLogs from './ComputeLogs'

const WATCHDOG = 'Watchdog'
const COMPUTE = 'Compute PC'      // not a container: ComputeLogs reads what TravelNet collected
const KEEP = 5000                 // lines held in the page
const STATE = { connected: ['green', 'Connected'], disconnected: ['gray', 'Disconnected'], error: ['red', 'Error'] }

// Log lines start with a UTC stamp: it is shown in the chosen time mode.
function Line({ text, level, prefectOnly }) {
  const { mode, transitions } = useTime()
  const parts = relabelLogLine(text, mode, transitions).split('|')
  if (parts.length < 2) return <div className={level === 'err' ? 'tn-tone-text tn-tone-red' : undefined}>{parts[0]}</div>
  // In the Prefect view "time | INFO | module | [PREFECT] message" reads "time | PREFECT | message".
  const word = prefectOnly ? 'PREFECT' : parts[1].trim()
  const message = prefectOnly ? ` ${parts.slice(3).join('|').trim().replace(/^\[PREFECT\]\s*/, '')}` : parts.slice(2).join('|')
  return (
    <div>
      {parts[0]}| <span className={`tn-tone-text tn-tone-${prefectOnly ? 'pink' : LEVEL_TONE[level] || 'gray'}`}>{word}</span> |{message}
    </div>
  )
}

/** A live tail of one service's log. The stream stops while the page is hidden and when it is closed. */
function Stream({ source, config }) {
  const watchdog = source === WATCHDOG
  const travelnet = source === 'TravelNet'
  const container = source === 'Trevor' ? config.trevor_container : config.container
  const [lines, setLines] = useState([])
  const [status, setStatus] = useState('disconnected')
  const [count, setCount] = useState(String(config.default_lines || 200))
  const [minRank, setMinRank] = useState(20)
  const [prefectOnly, setPrefectOnly] = useState(false)
  const [follow, setFollow] = useState(true)
  const [problem, setProblem] = useState(null)
  const [fetched, setFetched] = useState(null)
  const stream = useRef(null)     // the EventSource, or the poll timer for the Watchdog
  const countRef = useRef(count)
  const box = useRef(null)
  countRef.current = count
  const wanted = () => Math.max(1, parseInt(countRef.current, 10) || 200)

  const stop = useCallback(() => {
    if (stream.current?.close) stream.current.close()
    else clearInterval(stream.current)
    stream.current = null
    setStatus('disconnected')
  }, [])

  const start = useCallback(() => {
    stop()
    setLines([])
    setProblem(null)
    if (watchdog) {
      let live = true
      const read = async () => {
        try {
          const data = await apiJson(`/api/watchdog/logs?lines=${wanted()}`)
          if (!live) return
          setProblem(data.error || null)
          setLines(data.error ? [] : (data.lines ?? []).map((text) => ({ text, level: levelForLine(text) })))
          if (!data.error) setFetched(new Date().toISOString())
        } catch {
          if (!live) return
          setProblem('Watchdog unavailable')
          setLines([])
        }
      }
      read()
      const timer = setInterval(read, 5000)
      stream.current = { close: () => { live = false; clearInterval(timer) } }
      return
    }
    const es = openEventSource(`/logs/stream?lines=${wanted()}&container=${encodeURIComponent(container)}`)
    stream.current = es
    setStatus('connected')
    es.onopen = () => setStatus('connected')
    es.onmessage = (e) => setLines((prev) => [...prev, { text: e.data, level: levelForLine(e.data) }].slice(-KEEP))
    es.onerror = () => { es.close(); setStatus('error') }
  }, [watchdog, container, stop])

  useEffect(() => {
    const visibility = () => (document.hidden ? stop() : start())
    if (!document.hidden) start()
    document.addEventListener('visibilitychange', visibility)
    return () => { document.removeEventListener('visibilitychange', visibility); stop() }
  }, [start, stop])

  const shown = watchdog ? lines : visibleLines(lines, { travelnet, prefectOnly, minRank })
  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight }, [follow, shown.length, lines])

  const [stateTone, stateText] = STATE[status]
  return (
    <Card title={`${source} log`} aside={watchdog ? <span className="tn-foot">Every 5 seconds</span> : <Pill tone={stateTone}>{stateText}</Pill>}>
      {!watchdog && !prefectOnly && (
        <Chips label="Lowest level shown" options={LEVELS.map(([l]) => l)} value={LEVELS.find(([, r]) => r === minRank)[0]}
          onChange={(label) => setMinRank(LEVELS.find(([l]) => l === label)[1])} />
      )}
      <div className="tn-toolbar">
        <Field label="Lines" type="number" inputMode="numeric" min="10" max="2000" step="50" value={count} onChange={(e) => setCount(e.target.value)} />
        <Check label="Follow" checked={follow} onChange={setFollow} />
        {travelnet && <Check label="Prefect only" checked={prefectOnly} onChange={setPrefectOnly} />}
        <Button kind="tinted" onClick={start}>Reconnect</Button>
        <Button kind="plain" onClick={() => setLines([])}>Clear</Button>
      </div>
      {problem && <p className="tn-note tn-tone-red">{problem}</p>}
      <div ref={box} className="tn-log tn-log-wrap" tabIndex={0} role="log" aria-label={`${source} log`} aria-live="off">
        {shown.map((l, i) => <Line key={i} text={l.text} level={l.level} prefectOnly={travelnet && prefectOnly} />)}
        {shown.length === 0 && !problem && <div>Waiting for log lines…</div>}
      </div>
      {watchdog && <p className="tn-foot">{fetched ? <>Last read <FetchedAt value={fetched} /></> : 'Reading…'}</p>}
    </Card>
  )
}

function FetchedAt({ value }) {
  const { fmt } = useTime()
  return fmt(value, { precision: 'second', dateless: true })
}

export default function LogsPage() {
  const [config, setConfig] = useState(null)
  const [error, setError] = useState(false)
  const [source, setSource] = useState('TravelNet')
  useEffect(() => { apiJson('/api/logs/config').then(setConfig).catch(() => setError(true)) }, [])
  const sources = ['TravelNet', 'Trevor', WATCHDOG, ...(DEMO ? [] : [COMPUTE])]
  return (
    <>
      <Chips label="Which log" options={sources} value={source} onChange={setSource} />
      {error && <p className="tn-note tn-tone-red">The log settings could not be read.</p>}
      {source === COMPUTE ? <ComputeLogs />
        : !config ? !error && <Card><Skeleton /><Skeleton width="70%" /></Card>
          : <Stream key={source} source={source} config={config} />}
    </>
  )
}
