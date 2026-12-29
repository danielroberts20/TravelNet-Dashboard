import { useEffect, useRef, useState } from 'react'
import { Time } from '../../components/Time'
import { usePolling } from '../../hooks/usePolling'
import { Button, Card, Check, Chips, Field, Skeleton } from '../../ui'
import { filterLog, logText } from './logFilter'

const LEVELS = { 'All lines': 'info', 'Warnings and errors': 'warning', Errors: 'error' }

function Log() {
  const { data, error } = usePolling('/api/v1/system/watchdog/log?lines=500', 10000)
  const [level, setLevel] = useState('All lines')
  const [text, setText] = useState('')
  const [follow, setFollow] = useState(true)
  const [wrap, setWrap] = useState(true)
  const box = useRef(null)
  const rows = filterLog(data?.lines || [], LEVELS[level], text)

  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight }, [follow, rows.length, data])

  const download = () => {
    const url = URL.createObjectURL(new Blob([logText(rows)], { type: 'text/plain' }))
    Object.assign(document.createElement('a'), { href: url, download: 'watchdog-log.txt' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  if (!data && !error) return <><Skeleton /><Skeleton width="70%" /></>
  return (
    <>
      <Chips label="Which lines" options={Object.keys(LEVELS)} value={level} onChange={setLevel} />
      <div className="tn-toolbar">
        <Field label="Contains" type="search" value={text} onChange={(e) => setText(e.target.value)} />
        <Check label="Follow" checked={follow} onChange={setFollow} />
        <Check label="Wrap" checked={wrap} onChange={setWrap} />
        <Button kind="tinted" disabled={rows.length === 0} onClick={download}>Download</Button>
      </div>
      {(error || data?.lines === null) && <p className="tn-note tn-tone-red">The log could not be read just now.</p>}
      <div ref={box} className={wrap ? 'tn-log tn-log-wrap' : 'tn-log'} tabIndex={0} role="log" aria-label="Watchdog log" aria-live="off">
        {rows.map((r, i) => (
          <div key={i} className={r.level === 'info' ? undefined : `tn-tone-text tn-tone-${r.level === 'error' ? 'red' : 'orange'}`}>
            {r.at && <Time value={r.at} precision="second" className="tn-log-time" />}{r.text}
          </div>
        ))}
        {rows.length === 0 && data?.lines && <div>No line matches.</div>}
      </div>
      <p className="tn-foot">{rows.length} of the last {data?.lines?.length ?? 0} lines. Addresses and file paths are hidden.</p>
    </>
  )
}

/** The Watchdog's own log, read only once it is opened. */
export default function LogCard() {
  const [open, setOpen] = useState(false)
  return (
    <Card title="Log" aside={<Button kind="plain" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</Button>}>
      {open && <Log />}
    </Card>
  )
}
