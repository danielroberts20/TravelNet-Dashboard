import { useEffect, useRef, useState } from 'react'
import { yaml } from '@codemirror/lang-yaml'
import { oneDark } from '@codemirror/theme-one-dark'
import { EditorView, basicSetup } from 'codemirror'
import { apiFetch } from '../../api'
import { useRestartContainer } from '../../hooks/useRestartContainer'
import { Button, Check, Sheet } from '../../ui'

const SERVICES = [
  { key: 'travelnet', label: 'TravelNet API' },
  { key: 'travelnet-dashboard', label: 'Dashboard' },
  { key: 'trevor', label: 'Trevor' },
]

/** Edit travel.yml, the itinerary, and restart the services that read it. */
export default function TravelFileSheet({ onClose }) {
  const [modified, setModified] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [status, setStatus] = useState(null)
  const [saving, setSaving] = useState(false)
  const [picked, setPicked] = useState({ travelnet: true })
  const [restarting, setRestarting] = useState(false)
  const holder = useRef(null)
  const editor = useRef(null)
  const saved = useRef('')
  const { restartContainer, Toast } = useRestartContainer()
  const text = () => editor.current?.state.doc.toString() ?? ''

  async function load() {
    setLoadError(null)
    try {
      const resp = await apiFetch('/api/travel-yml')
      const d = await resp.json()
      if (!resp.ok) { setLoadError(d.error || 'Load failed'); return }
      setModified(d.last_modified)
      const view = editor.current
      if (view) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: d.content } })
        saved.current = text()
      }
    } catch (e) {
      setLoadError(e.message)
    }
  }

  useEffect(() => {
    const view = new EditorView({
      doc: '',
      extensions: [basicSetup, yaml(), oneDark,
        EditorView.theme({ '&': { height: '50dvh' }, '.cm-scroller': { overflow: 'auto' }, '&.cm-focused': { outline: 'none' } })],
      parent: holder.current,
    })
    editor.current = view
    load()
    return () => { view.destroy(); editor.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    const content = text()
    setSaving(true)
    setStatus(null)
    try {
      const resp = await apiFetch('/api/travel-yml', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }),
      })
      const d = await resp.json()
      if (!resp.ok) throw new Error(d.error || 'Save failed')
      saved.current = content
      setStatus({ ok: true, text: 'Saved' })
      setModified(d.last_modified)
    } catch (e) {
      setStatus({ ok: false, text: e.message })
    } finally {
      setSaving(false)
    }
  }

  async function restart() {
    // The Dashboard goes last, so that the page does not reload part way through.
    const targets = SERVICES.filter((s) => picked[s.key])
      .sort((a, b) => (a.key === 'travelnet-dashboard') - (b.key === 'travelnet-dashboard'))
    setRestarting(true)
    for (const { key } of targets) await restartContainer(key)
    setRestarting(false)
  }

  const close = () => {
    if (text() === saved.current || window.confirm('Close without saving your changes?')) onClose()
  }
  const count = SERVICES.filter((s) => picked[s.key]).length

  return (
    <Sheet title="Travel file" wide onClose={close}>
      <div className="tn-actions" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <p className={loadError ? 'tn-note tn-tone-red' : 'tn-foot'}>
          {loadError || (modified ? `Last modified: ${new Date(modified).toLocaleString()}` : 'Loading…')}
        </p>
        <Button kind="plain" onClick={() => { if (text() === saved.current || window.confirm('Reload and lose your changes?')) load() }}>Reload</Button>
      </div>
      <div className="tn-editor" ref={holder} />
      {status && <p className={`tn-note tn-tone-${status.ok ? 'green' : 'red'}`} role="status">{status.text}</p>}
      <div className="tn-actions">
        <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Validate and save'}</Button>
      </div>

      <h3 className="tn-sub">Restart services</h3>
      <p className="tn-foot">Restart containers to apply YAML changes. The ingest API re-reads travel.yml on startup.</p>
      {SERVICES.map((s) => (
        <Check key={s.key} label={`${s.label} (${s.key})`} checked={!!picked[s.key]}
          onChange={(on) => setPicked((p) => ({ ...p, [s.key]: on }))} />
      ))}
      <div className="tn-actions">
        <Button kind="tinted" onClick={restart} disabled={restarting || count === 0}>
          {restarting ? 'Restarting…' : `Restart selected (${count})`}
        </Button>
      </div>
      <p className="tn-foot">The demo site (travelnet.dev) requires a Netlify rebuild to pick up changes.</p>
      {/* Inside the dialog, or the dialog would cover it. */}
      <Toast />
    </Sheet>
  )
}
