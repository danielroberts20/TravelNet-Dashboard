import { useState, useEffect, useRef } from 'react'
import { apiJson, apiFetch, apiUrl, openEventSource } from '../api'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { Time } from '../components/Time'

function timeSince(ts) {
  if (!ts) return '—'
  const secs = Math.floor(Date.now() / 1000) - ts
  const days = Math.floor(secs / 86400)
  const hrs  = Math.floor((secs % 86400) / 3600)
  const mins = Math.floor((secs % 3600) / 60)
  if (days > 0) return `${days}d ${hrs}h ago`
  if (hrs > 0)  return `${hrs}h ${mins}m ago`
  return `${mins}m ago`
}

function BackupCard({ label, info }) {
  if (!info) {
    return (
      <div className="backup-card empty">
        <div><div className="backup-label">{label}</div></div>
        <div className="dim" style={{ fontFamily: 'var(--mono)', fontSize: '12px' }}>No backup found</div>
        <div />
      </div>
    )
  }
  if (info.error) {
    return (
      <div className="backup-card error">
        <div><div className="backup-label">{label}</div></div>
        <div style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--red)' }}>{info.error}</div>
        <div />
      </div>
    )
  }
  const cls = info.stale ? 'stale' : 'ok'
  return (
    <div className={`backup-card ${cls}`}>
      <div>
        <div className="backup-label">{label}</div>
        <div className="backup-meta">{info.filename}</div>
      </div>
      <div>
        <Badge variant={info.stale ? 'red' : 'green'}>{info.stale ? '⚠ Stale' : '✓ OK'}</Badge>
        <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-dim)', marginLeft: '10px' }}>
          {info.modified_ts ? <Time value={info.modified_ts} /> : info.modified} · {timeSince(info.modified_ts)}
        </span>
        <div className="backup-meta" style={{ marginTop: '4px' }}>{info.size_mb} MB</div>
      </div>
      <div className="backup-count">{info.count} backup{info.count !== 1 ? 's' : ''} stored</div>
    </div>
  )
}

function RunButton({ depId, triggering, trigResult, onRun }) {
  if (!depId) return null
  const isRunning = triggering.has(depId)
  const result    = trigResult[depId]
  return (
    <button
      className="btn btn-ghost"
      style={{ fontSize: '11px', padding: '3px 10px' }}
      onClick={() => onRun(depId)}
      disabled={isRunning}
    >
      {isRunning
        ? 'Running…'
        : result === 'ok'
          ? '✓ Triggered'
          : result === 'error'
            ? '✗ Failed'
            : '▶ Run Now'}
    </button>
  )
}

function Section({ title, cards, depId, triggering, trigResult, onRun }) {
  return (
    <div className="backup-section">
      <div style={{ marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span className="card-title">{title}</span>
        <RunButton depId={depId} triggering={triggering} trigResult={trigResult} onRun={onRun} />
      </div>
      {cards.map(({ label, info }) => <BackupCard key={label} label={label} info={info} />)}
    </div>
  )
}

// ── Restore modal ─────────────────────────────────────────────────────────────
//
// Flow: pick a backup → (optional dry run) → STAGE it (downloaded, decrypted, verified, saved next to the live
// database; nothing is replaced) → review the comparison with the live database → type RESTORE → a helper on the Pi
// stops the services, keeps the old database whole, swaps, restarts and rolls back if the API does not return.

function lineColor(level, text) {
  if (level === 'error')   return 'var(--red)'
  if (level === 'success') return 'var(--green)'
  if (text.startsWith('✓')) return 'var(--green)'
  if (text.startsWith('✗')) return 'var(--red)'
  if (text.startsWith('ℹ')) return 'var(--accent)'
  return 'var(--text)'
}

function formatSize(bytes) {
  if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + ' MB'
  if (bytes >= 1e3) return (bytes / 1e3).toFixed(1) + ' KB'
  return bytes + ' B'
}

const fmt = n => (n == null ? '—' : n.toLocaleString())
const HELPER_SLOW_S = 30   // a request not picked up after this long suggests the Pi helper is not installed

// Parse one SSE block ("data: level|text") into {level, text}.
function parseSse(block) {
  if (!block.startsWith('data: ')) return null
  const data = block.slice(6)
  const sep  = data.indexOf('|')
  return { level: sep >= 0 ? data.slice(0, sep).trim() : 'info', text: sep >= 0 ? data.slice(sep + 1) : data }
}

function RestoreModal({ open, onClose }) {
  // configure | stream | review | waiting
  const [phase, setPhase]           = useState('configure')
  const [backups, setBackups]       = useState(null)
  const [listError, setListError]   = useState('')
  const [listLoading, setLoading]   = useState(false)
  const [selected, setSelected]     = useState(null)
  const [mode, setMode]             = useState('dry')      // dry | stage
  const [lines, setLines]           = useState([])
  const [streamDone, setStreamDone] = useState(null)       // null | 'done' | 'staged' | 'failed'
  const [staged, setStaged]         = useState(null)       // {staged, comparison, warnings, pending, status}
  const [showAll, setShowAll]       = useState(false)
  const [confirmText, setConfirm]   = useState('')
  const [reviewErr, setReviewErr]   = useState('')
  const [busy, setBusy]             = useState(false)
  const [progress, setProgress]     = useState(null)       // waiting phase: {kind, text}
  const esRef     = useRef(null)
  const outputRef = useRef(null)
  const pollRef   = useRef(null)
  const startedAt = useRef(0)

  useEffect(() => {
    if (!open) return
    resetConfigure()
    loadBackups()
    loadStaged()
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight
  }, [lines])

  useEffect(() => () => { stopStreams(); stopPolling() }, [])

  function stopStreams() { if (esRef.current) { esRef.current.close(); esRef.current = null } }
  function stopPolling() { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null } }

  function resetConfigure() {
    setPhase('configure'); setSelected(null); setConfirm(''); setLines([]); setStreamDone(null)
    setStaged(null); setReviewErr(''); setProgress(null); setShowAll(false)
    stopStreams(); stopPolling()
  }

  async function loadBackups() {
    setLoading(true); setListError('')
    try {
      const d = await apiJson('/api/database/restore/list')
      if (d.error) throw new Error(d.error)
      setBackups(d.backups || [])
    } catch (e) {
      setListError(e.message)
    } finally {
      setLoading(false)
    }
  }

  // A backup staged earlier (modal closed before confirming) can be picked up again.
  async function loadStaged() {
    try {
      const resp = await apiFetch('/api/database/restore/staged')
      const d = await resp.json()
      if (resp.ok) setStaged(d)
    } catch { /* optional: the configure screen works without it */ }
  }

  function startDryRun() {
    setMode('dry'); setLines([]); setStreamDone(null); setPhase('stream')
    const es = openEventSource(`/api/database/restore/stream?${new URLSearchParams({ filename: selected })}`)
    esRef.current = es
    es.onmessage = (event) => {
      const line = parseSse('data: ' + event.data)
      if (line) setLines(prev => [...prev, line])
    }
    es.onerror = () => { es.close(); esRef.current = null; setStreamDone('done') }
  }

  // Staging changes state on the server, so it is a POST (read with fetch, not EventSource).
  async function startStage() {
    setMode('stage'); setLines([]); setStreamDone(null); setPhase('stream')
    let sawStaged = false
    try {
      const resp = await apiFetch(`/api/database/restore/stage?${new URLSearchParams({ filename: selected })}`, { method: 'POST' })
      if (!resp.ok || !resp.body) {
        const d = await resp.json().catch(() => ({}))
        setLines([{ level: 'error', text: '✗ ' + (d.error || d.detail || `Staging failed (${resp.status})`) }])
        setStreamDone('failed')
        return
      }
      const reader = resp.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let idx
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const line = parseSse(buf.slice(0, idx))
          buf = buf.slice(idx + 2)
          if (!line) continue
          if (line.text.includes('Staged.')) sawStaged = true
          setLines(prev => [...prev, line])
        }
      }
    } catch (e) {
      setLines(prev => [...prev, { level: 'error', text: '✗ ' + e.message }])
    }
    setStreamDone(sawStaged ? 'staged' : 'failed')
  }

  async function openReview() {
    setReviewErr(''); setConfirm(''); setShowAll(false)
    try {
      const resp = await apiFetch('/api/database/restore/staged')
      const d = await resp.json()
      if (!resp.ok || !d.staged) { setReviewErr(d.error || d.detail || 'Nothing is staged.'); setStaged(null); return }
      setStaged(d)
      setPhase('review')
    } catch (e) {
      setReviewErr(e.message)
    }
  }

  async function discardStaged() {
    setBusy(true)
    try { await apiFetch('/api/database/restore/staged', { method: 'DELETE' }) } catch { /* ignore */ }
    setStaged(null); setBusy(false); setPhase('configure')
  }

  async function confirmRestore() {
    setBusy(true); setReviewErr('')
    try {
      const resp = await apiFetch('/api/database/restore/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: confirmText }),
      })
      const d = await resp.json()
      if (!resp.ok) { setReviewErr(d.error || d.detail || 'The restore request was refused.'); return }
      startedAt.current = Date.now()
      setProgress({ kind: 'queued', text: 'Waiting for the restore helper on the Pi to pick the request up…' })
      setPhase('waiting')
      stopPolling()
      pollRef.current = setInterval(pollStatus, 3000)
    } catch (e) {
      setReviewErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  // Plain fetch: while the services restart the Dashboard itself is down, which must not trigger the global
  // "backend offline" banner or a login redirect. An unreadable answer simply means "still restarting".
  async function pollStatus() {
    const elapsed = Math.round((Date.now() - startedAt.current) / 1000)
    let d = null
    try {
      const resp = await fetch(apiUrl('/api/database/restore/status'), { credentials: 'include' })
      if (resp.status === 401) {
        stopPolling()
        setProgress({ kind: 'relogin', text: 'The Dashboard restarted and needs you to log in again. Reload to see the result; the previous database is kept on the Pi either way.' })
        return
      }
      if (resp.ok) d = await resp.json()
    } catch { /* services are down for the swap */ }

    if (!d) {
      setProgress({ kind: 'restarting', text: 'The services are restarting for the swap. This takes 1–2 minutes…' })
      return
    }
    const st = d.status
    if (st && ['ok', 'rolled_back', 'failed', 'rejected'].includes(st.state)) {
      stopPolling()
      setProgress({ kind: st.state, text: st.message, snapshot: st.snapshot })
    } else if (st && st.state === 'running') {
      setProgress({ kind: 'running', text: 'Swapping the database…' })
    } else if (d.pending) {
      setProgress({
        kind: elapsed > HELPER_SLOW_S ? 'slow' : 'queued',
        text: elapsed > HELPER_SLOW_S
          ? 'The request has not been picked up. The restore helper may not be installed on the Pi (restore-db.path); see the restore runbook.'
          : 'Waiting for the restore helper on the Pi to pick the request up…',
      })
    } else {
      setProgress({ kind: 'running', text: 'Starting the swap…' })
    }
  }

  function handleClose() {
    stopStreams(); stopPolling()
    if (phase === 'waiting' && progress && ['ok', 'rolled_back', 'relogin'].includes(progress.kind)) window.location.reload()
    else onClose()
  }

  const mono = { fontFamily: 'var(--mono)', fontSize: '12px' }
  const rows = staged?.comparison || []
  const changed = rows.filter(r => r.staged !== r.live)
  const shown = showAll ? rows : changed
  const canConfirm = confirmText === 'RESTORE' && !busy
  const finalKinds = ['ok', 'rolled_back', 'failed', 'rejected', 'relogin']

  return (
    <Modal open={open} onClose={handleClose} title="⚠ Restore from Backup" width="min(700px, 94vw)">

      {/* ── Phase: configure ── */}
      {phase === 'configure' && (
        <div>
          <p style={{ fontSize: '13px', color: 'var(--text-dim)', marginBottom: '20px' }}>
            Select a backup from Cloudflare R2. A dry run only inspects it. Staging verifies it and lets you compare it
            with the live database before anything is replaced.
          </p>

          {staged?.staged && (
            <div style={{ border: '1px solid var(--accent)', borderRadius: 'var(--radius)', padding: '10px 14px', marginBottom: '16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text)', marginBottom: '8px' }}>
                A backup is already staged: <code style={mono}>{staged.staged.filename}</code>
                {' '}({Math.ceil(staged.staged.expires_in_s / 60)} min left)
              </div>
              <button className="btn btn-ghost" style={{ fontSize: '11px', padding: '3px 10px' }} onClick={openReview}>
                Review staged backup…
              </button>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <label className="field-label" style={{ margin: 0 }}>Available backups</label>
            <button className="btn btn-ghost" style={{ fontSize: '11px', padding: '3px 10px' }} onClick={loadBackups} disabled={listLoading}>
              {listLoading ? 'Loading…' : '↺ Refresh'}
            </button>
          </div>

          {listLoading && !backups && <div style={{ ...mono, color: 'var(--text-dim)', marginBottom: '16px' }}>Loading…</div>}
          {listError && <div style={{ ...mono, color: 'var(--red)', marginBottom: '16px' }}>{listError}</div>}
          {reviewErr && <div style={{ ...mono, color: 'var(--red)', marginBottom: '16px' }}>{reviewErr}</div>}

          {backups && (
            <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', overflow: 'hidden', marginBottom: '20px' }}>
              {backups.length === 0 ? (
                <div style={{ padding: '16px', ...mono, color: 'var(--text-dim)' }}>No backups found.</div>
              ) : backups.map((b, i) => (
                <div
                  key={b.filename}
                  onClick={() => setSelected(b.filename)}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '10px 14px', cursor: 'pointer',
                    background: selected === b.filename ? 'var(--red-lo)' : 'transparent',
                    borderLeft: selected === b.filename ? '3px solid var(--red)' : '3px solid transparent',
                    borderBottom: i < backups.length - 1 ? '1px solid var(--border)' : 'none',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ ...mono, color: 'var(--text-hi)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.filename}</div>
                    <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-dim)', marginTop: '2px' }}>{formatSize(b.size_bytes)}</div>
                  </div>
                  {selected === b.filename && <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--red)', flexShrink: 0 }}>Selected</span>}
                </div>
              ))}
            </div>
          )}

          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={handleClose}>Cancel</button>
            <button className="btn btn-ghost" onClick={startDryRun} disabled={!selected}
                    style={{ opacity: selected ? 1 : 0.4, cursor: selected ? 'pointer' : 'not-allowed' }}>
              Dry Run
            </button>
            <button className="btn btn-danger" onClick={startStage} disabled={!selected}
                    style={{ opacity: selected ? 1 : 0.4, cursor: selected ? 'pointer' : 'not-allowed' }}>
              Stage for Restore…
            </button>
          </div>
        </div>
      )}

      {/* ── Phase: stream (dry run or staging) ── */}
      {phase === 'stream' && (
        <div>
          <p style={{ fontSize: '13px', color: 'var(--text-dim)', marginBottom: '12px' }}>
            {mode === 'stage' ? 'Staging' : 'Dry run'}:{' '}
            <code style={{ fontFamily: 'var(--mono)', color: 'var(--text-hi)' }}>{selected}</code>
          </p>

          <div ref={outputRef} style={{
            background: '#0d0f14', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
            padding: '12px 14px', ...mono, height: '320px', overflowY: 'auto', marginBottom: '16px', lineHeight: 1.6,
          }}>
            {lines.length === 0 && !streamDone && <span style={{ color: 'var(--text-dim)' }}>Connecting…</span>}
            {lines.map((line, i) => <div key={i} style={{ color: lineColor(line.level, line.text) }}>{line.text}</div>)}
          </div>

          {streamDone === 'done' && <div style={{ ...mono, color: 'var(--green)', marginBottom: '12px' }}>✓ Done.</div>}
          {streamDone === 'failed' && <div style={{ ...mono, color: 'var(--red)', marginBottom: '12px' }}>✗ Staging did not complete. Nothing was changed.</div>}

          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => { stopStreams(); setPhase('configure'); loadStaged() }}>← Back</button>
            {streamDone === 'done' && mode === 'dry' && (
              <button className="btn btn-danger" onClick={startStage}>Stage for Restore…</button>
            )}
            {streamDone === 'staged' && (
              <button className="btn btn-danger" onClick={openReview}>Review &amp; Restore…</button>
            )}
          </div>
        </div>
      )}

      {/* ── Phase: review (compare, then confirm) ── */}
      {phase === 'review' && staged?.staged && (
        <div>
          <p style={{ fontSize: '13px', color: 'var(--text-dim)', marginBottom: '12px' }}>
            Staged backup: <code style={{ fontFamily: 'var(--mono)', color: 'var(--text-hi)' }}>{staged.staged.filename}</code>
            {' '}· valid for {Math.ceil(staged.staged.expires_in_s / 60)} more min
          </p>

          {staged.warnings?.length > 0 && (
            <div style={{ background: 'var(--red-lo)', border: '1px solid var(--red)', borderRadius: 'var(--radius)', padding: '10px 14px', marginBottom: '14px' }}>
              <div style={{ fontSize: '12px', color: 'var(--red)', fontWeight: 600, marginBottom: '6px' }}>
                This backup has noticeably less data than the live database:
              </div>
              {staged.warnings.map(w => <div key={w} style={{ ...mono, color: 'var(--red)' }}>• {w}</div>)}
            </div>
          )}

          <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', maxHeight: '240px', overflowY: 'auto', marginBottom: '8px' }}>
            <table style={{ margin: 0, width: '100%' }}>
              <thead>
                <tr><th>Table</th><th style={{ textAlign: 'right' }}>Live now</th><th style={{ textAlign: 'right' }}>Backup</th><th style={{ textAlign: 'right' }}>Change</th></tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr><td colSpan={4} style={{ ...mono, color: 'var(--text-dim)' }}>Row counts are identical in every table.</td></tr>
                )}
                {shown.map(r => (
                  <tr key={r.table}>
                    <td style={mono}>{r.table}</td>
                    <td style={{ ...mono, textAlign: 'right' }}>{fmt(r.live)}</td>
                    <td style={{ ...mono, textAlign: 'right' }}>{fmt(r.staged)}</td>
                    <td style={{ ...mono, textAlign: 'right', color: r.delta < 0 || r.delta == null ? 'var(--red)' : 'var(--text-dim)' }}>
                      {r.delta == null ? 'missing' : (r.delta > 0 ? '+' : '') + r.delta.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label style={{ fontSize: '11px', color: 'var(--text-dim)', display: 'block', marginBottom: '14px' }}>
            <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} /> Show unchanged tables too
            {' '}({rows.length - changed.length} identical)
          </label>

          <div style={{ background: 'var(--red-lo)', border: '1px solid var(--red)', borderRadius: 'var(--radius)', padding: '12px 14px', marginBottom: '16px' }}>
            <p style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '10px' }}>
              The ingest API, the worker and the Dashboard will stop for about 1–2 minutes. Uploads during that time fail.
              The current database is kept whole on the Pi and put back automatically if the new one does not come up, but
              <strong> data collected since this backup will not be in the restored database.</strong>
            </p>
            <p style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '10px' }}>
              Type <code style={{ fontFamily: 'var(--mono)', background: 'rgba(0,0,0,.3)', padding: '1px 5px', borderRadius: '3px' }}>RESTORE</code> to confirm.
            </p>
            <input
              type="text" value={confirmText} placeholder="RESTORE"
              onChange={e => setConfirm(e.target.value)}
              style={{
                background: 'var(--bg)', border: '1px solid var(--border2)', color: 'var(--text-hi)',
                borderRadius: 'var(--radius)', padding: '7px 12px', fontFamily: 'var(--mono)', fontSize: '13px',
                width: '100%', outline: 'none',
              }}
            />
          </div>

          {reviewErr && <div style={{ ...mono, color: 'var(--red)', marginBottom: '14px' }}>{reviewErr}</div>}

          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={discardStaged} disabled={busy}>Discard staged backup</button>
            <button className="btn btn-ghost" onClick={() => setPhase('configure')} disabled={busy}>← Back</button>
            <button className="btn btn-danger" onClick={confirmRestore} disabled={!canConfirm}
                    style={{ opacity: canConfirm ? 1 : 0.4, cursor: canConfirm ? 'pointer' : 'not-allowed' }}>
              {busy ? 'Requesting…' : 'Restore now'}
            </button>
          </div>
        </div>
      )}

      {/* ── Phase: waiting for the host helper ── */}
      {phase === 'waiting' && progress && (
        <div>
          <p style={{ fontSize: '13px', color: 'var(--text-dim)', marginBottom: '16px' }}>
            Restoring <code style={{ fontFamily: 'var(--mono)', color: 'var(--text-hi)' }}>{staged?.staged?.filename || selected}</code>
          </p>
          <div style={{
            ...mono, lineHeight: 1.7, marginBottom: '16px', padding: '14px',
            border: '1px solid var(--border)', borderRadius: 'var(--radius)',
            color: progress.kind === 'ok' ? 'var(--green)' : ['failed', 'rejected', 'rolled_back', 'slow'].includes(progress.kind) ? 'var(--red)' : 'var(--text)',
          }}>
            {progress.kind === 'ok' && '✓ '}
            {['failed', 'rejected', 'rolled_back'].includes(progress.kind) && '✗ '}
            {progress.text}
            {progress.kind === 'rolled_back' && <div style={{ color: 'var(--text-dim)', marginTop: '6px' }}>Your previous database is back in place.</div>}
            {progress.kind === 'ok' && progress.snapshot && (
              <div style={{ color: 'var(--text-dim)', marginTop: '6px' }}>The previous database is kept on the Pi in {progress.snapshot}.</div>
            )}
            {['failed', 'rejected'].includes(progress.kind) && <div style={{ color: 'var(--text-dim)', marginTop: '6px' }}>The live database was not replaced.</div>}
            {!finalKinds.includes(progress.kind) && progress.kind !== 'slow' && (
              <div style={{ color: 'var(--text-dim)', marginTop: '6px' }}>You can leave this open; it checks every few seconds.</div>
            )}
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={handleClose}>
              {['ok', 'rolled_back', 'relogin'].includes(progress.kind) ? 'Reload Dashboard' : 'Close'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

const BACKUP_DEP_NAMES = ['backup-db', 'backup-db-to-cloudflare']

export default function Backups() {
  const [data, setData]           = useState(null)
  const [loading, setLoading]     = useState(true)
  const [error, setError]         = useState(null)
  const [restoreOpen, setRestore] = useState(false)
  const [depIds, setDepIds]       = useState({})   // name → prefect deployment id
  const [triggering, setTriggering] = useState(new Set())
  const [trigResult, setTrigResult] = useState({}) // depId → 'ok' | 'error'

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const d = await apiJson('/api/backups')
      if (d.error) throw new Error(d.error)
      setData(d)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  async function loadDeployments() {
    try {
      const deps = await apiJson('/api/prefect/deployments')
      if (!Array.isArray(deps)) return
      const map = {}
      for (const dep of deps) {
        if (BACKUP_DEP_NAMES.includes(dep.name)) map[dep.name] = dep.id
      }
      setDepIds(map)
    } catch (_) {}
  }

  async function triggerBackup(depId) {
    setTriggering(s => new Set([...s, depId]))
    try {
      const resp = await apiFetch(`/api/prefect/run/${depId}`, { method: 'POST' })
      const result = resp.ok ? 'ok' : 'error'
      setTrigResult(s => ({ ...s, [depId]: result }))
      setTimeout(() => setTrigResult(s => { const n = { ...s }; delete n[depId]; return n }), 4000)
    } catch (_) {
      setTrigResult(s => ({ ...s, [depId]: 'error' }))
      setTimeout(() => setTrigResult(s => { const n = { ...s }; delete n[depId]; return n }), 4000)
    } finally {
      setTriggering(s => { const n = new Set(s); n.delete(depId); return n })
    }
  }

  useEffect(() => { load(); loadDeployments() }, [])

  const local     = data?.local  || {}
  const remote    = data?.remote || null
  const staleDays = data?.stale_days ?? 7

  return (
    <>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h1>Backups</h1>
            <p>Local and remote backup status. Stale threshold: {staleDays} days (Revolut {data?.stale_days_by_source?.revolut ?? staleDays}, Wise {data?.stale_days_by_source?.wise ?? staleDays}).</p>
          </div>
          <button className="btn btn-ghost" onClick={load}>↺ Refresh</button>
        </div>
      </div>

      {loading && (
        <div style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--text-dim)', marginBottom: '16px' }}>
          Loading…
        </div>
      )}
      {error && (
        <div style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--red)', marginBottom: '16px' }}>
          Failed to load: {error}
        </div>
      )}

      {data && (
        <>
          <Section title="Remote (Cloudflare R2)" cards={[{ label: 'Cloudflare R2 (DB)', info: remote }]}
            depId={depIds['backup-db-to-cloudflare']} triggering={triggering} trigResult={trigResult} onRun={triggerBackup} />
          <Section title="Local — Database" cards={[{ label: 'Database', info: local.db }]}
            depId={depIds['backup-db']} triggering={triggering} trigResult={trigResult} onRun={triggerBackup} />
          <Section title="Local — Uploads" cards={[
            { label: 'Health',                   info: local.health },
            { label: 'Workouts',                 info: local.workouts },
            { label: 'Location (Shortcuts)',     info: local.location?.shortcut || local.location },
            { label: 'Location (Overland)',      info: local.location?.overland || local.location },
            { label: 'Revolut',                  info: local.revolut },
            { label: 'Wise',                     info: local.wise },
            { label: 'FX Rates',                 info: local.fx },
          ]} />
        </>
      )}

      {/* Danger zone */}
      <div style={{ marginTop: '40px', border: '1px solid var(--red)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--red)', background: 'var(--red-lo)', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ color: 'var(--red)', fontSize: '15px' }}>⚠</span>
          <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--red)' }}>Danger Zone</span>
        </div>

        <div style={{ background: 'var(--surface)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', gap: '16px', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: '13px', color: 'var(--text-hi)', marginBottom: '3px' }}>Restore from Backup</div>
              <div style={{ fontSize: '12px', color: 'var(--text-dim)' }}>
                Restore the database from a Cloudflare R2 backup: dry run, stage and compare, then a safe swap with automatic rollback.
              </div>
            </div>
            <button className="btn btn-danger" style={{ flexShrink: 0 }} onClick={() => setRestore(true)}>Restore…</button>
          </div>
        </div>
      </div>

      <RestoreModal open={restoreOpen} onClose={() => setRestore(false)} />
    </>
  )
}
