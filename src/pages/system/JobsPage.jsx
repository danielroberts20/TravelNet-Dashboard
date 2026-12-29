import { useEffect, useState } from 'react'
import { apiFetch, apiJson } from '../../api'
import { Time } from '../../components/Time'
import { useTime } from '../../contexts/TimeContext'
import { usePolling } from '../../hooks/usePolling'
import { scheduleZoneNote } from '../../scheduleZone'
import { Button, Card, Empty, Pill, Sheet, Skeleton, StatusLine } from '../../ui'
import { tone } from './common'

// How long a run started here keeps showing its result, as the job's own state can be a cached one for a while.
const SHOWN_MS = 30 * 60 * 1000

function JobRow({ job, run, queuing, onOpen, onRun }) {
  const { transitions } = useTime()
  const running = queuing || (run && !run.done)
  const shown = run || job
  const body = (
    <>
      <span className="tn-headline">{job.name}</span>
      <span className="tn-badges">
        <Pill tone={tone(shown.status)}>{shown.status_label}</Pill>
        {job.paused && job.status_label !== 'Paused' && <Pill tone="orange">Paused</Pill>}
      </span>
      {job.description && <span className="tn-row-sub">{job.description}</span>}
      <span className="tn-row-sub">
        {[job.schedule && job.schedule + scheduleZoneNote(job.timezone, transitions), job.next_in && `next ${job.next_in}`].filter(Boolean).join(' · ')}
      </span>
      {job.last_run && (
        <span className="tn-row-sub">
          {job.last_run.label} {job.last_run.ago}, <Time value={job.last_run.at} />{job.last_run.duration && `, took ${job.last_run.duration}`}
        </span>
      )}
    </>
  )
  return (
    <div className="tn-item tn-job">
      {job.run_id || run
        ? <button type="button" className="tn-job-main" onClick={onOpen}>{body}</button>
        : <div className="tn-job-main">{body}</div>}
      <Button kind="tinted" aria-label={`Run ${job.name}`} disabled={running || !job.can_run} onClick={onRun}>
        {queuing ? 'Queuing…' : running ? 'Running…' : 'Run'}
      </Button>
    </div>
  )
}

function RunSheet({ job, runId, onClose }) {
  const { data, error } = usePolling(`/api/v1/system/jobs/runs/${runId}`, 5000)
  const run = data?.run
  return (
    <Sheet title={job.name} onClose={onClose}>
      {job.description && <p className="tn-foot">{job.description}</p>}
      {!data && !error && <><Skeleton /><Skeleton width="70%" /></>}
      {(error || (data && !run)) && <p className="tn-note tn-tone-red">This run could not be read.</p>}
      {run && (
        <>
          <p><Pill tone={tone(run.status)}>{run.status_label}</Pill></p>
          <dl className="tn-facts">
            <div><dt>Kind</dt><dd>{run.kind_label}</dd></div>
            {run.started_at && <div><dt>Started</dt><dd><Time value={run.started_at} precision="second" /></dd></div>}
            {run.duration && <div><dt>Took</dt><dd>{run.duration}</dd></div>}
          </dl>
          <h3 className="tn-headline">Return value</h3>
          {run.result != null
            ? <pre className="tn-log tn-log-wrap">{run.result}</pre>
            : <p className="tn-foot">Not available here.{run.ui_url && <> <a href={run.ui_url} target="_blank" rel="noreferrer">View in Prefect</a></>}</p>}
        </>
      )}
    </Sheet>
  )
}

/** Every scheduled job: its state, when it last ran and runs next, and a button to run it now. */
export default function JobsPage() {
  const { data, error, reload } = usePolling('/api/v1/system/jobs', 30000)
  const [queuing, setQueuing] = useState(null)
  const [runs, setRuns] = useState({})      // job id -> the run started here
  const [open, setOpen] = useState(null)    // { job, runId }
  const [problem, setProblem] = useState(null)

  // Follow the runs started here until they finish.
  useEffect(() => {
    const pending = Object.entries(runs).filter(([, r]) => !r.done)
    if (pending.length === 0) return
    const timer = setInterval(() => {
      for (const [jobId, r] of pending) {
        apiJson(`/api/v1/system/jobs/runs/${r.id}`).then((d) => {
          if (!d.run) return
          setRuns((s) => ({ ...s, [jobId]: { ...d.run, id: r.id } }))
          if (!d.run.done) return
          reload()
          setTimeout(() => setRuns((s) => { const next = { ...s }; delete next[jobId]; return next }), SHOWN_MS)
        }).catch(() => {})     // a failed check is tried again
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [runs, reload])

  async function start(job) {
    setQueuing(job.id)
    setProblem(null)
    try {
      const resp = await apiFetch(`/api/prefect/run/${job.id}`, { method: 'POST' })
      const body = await resp.json()
      if (!resp.ok) throw new Error(body.error || `HTTP ${resp.status}`)
      setRuns((s) => ({ ...s, [job.id]: { id: body.flow_run_id, status: 'warn', status_label: 'Scheduled', done: false } }))
    } catch (e) {
      setProblem(`${job.name} was not started: ${e.message}`)
    } finally {
      setQueuing(null)
    }
  }

  if (!data) return error ? <StatusLine tone="red">Could not load: {error}</StatusLine> : <Card><Skeleton /><Skeleton width="70%" /></Card>
  return (
    <>
      <StatusLine tone={tone(data.line.status)}>{data.line.text}</StatusLine>
      {problem && <p className="tn-note tn-tone-red" role="alert">{problem}</p>}
      {data.groups.length === 0 && <Card><Empty title="No jobs">The scheduler sent none.</Empty></Card>}
      <div className="tn-grid">
        {data.groups.map((g) => (
          <Card key={g.key} title={g.label} aside={<span className="tn-foot">{g.jobs.length}</span>}>
            {g.jobs.map((job) => (
              <JobRow key={job.id} job={job} run={runs[job.id]} queuing={queuing === job.id} onRun={() => start(job)}
                onOpen={() => setOpen({ job, runId: runs[job.id]?.id || job.run_id })} />
            ))}
          </Card>
        ))}
      </div>
      {open && <RunSheet job={open.job} runId={open.runId} onClose={() => setOpen(null)} />}
    </>
  )
}
