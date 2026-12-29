import { useState, useEffect } from 'react'
import { apiFetch } from '../../api'
import { formatDuration } from '../../places'
import { Button, Check, Field, Sheet } from '../../ui'

/** Deleting needs a tick and the place's ID typed back. */
export function DeletePlaceModal({ place, open, onClose, onDeleted }) {
  const [typed, setTyped]           = useState('')
  const [understood, setUnderstood] = useState(false)
  const [subCount, setSubCount]     = useState(null)
  const [busy, setBusy]             = useState(false)
  const [error, setError]           = useState(null)

  useEffect(() => {
    if (!open) return
    setTyped(''); setUnderstood(false); setError(null); setSubCount(null)
    apiFetch(`/api/places/${place.id}/sub-places`)
      .then(r => r.ok ? r.json() : null)
      .then(d => d && setSubCount(d.sub_places.length))
      .catch(() => {})
  }, [open, place.id])

  if (!open) return null
  const dur = formatDuration(place.total_time_mins)
  const canDelete = understood && typed.trim() === String(place.id) && !busy

  async function confirmDelete() {
    setBusy(true); setError(null)
    try {
      const resp = await apiFetch(`/api/places/${place.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm_id: place.id }),
      })
      const d = await resp.json()
      if (resp.ok) onDeleted(d)
      else setError(d.detail?.message ?? d.detail ?? d.error ?? 'Delete failed')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Delete place" onClose={busy ? () => {} : onClose}>
      <p><strong>{place.label ?? 'Unlabelled place'}</strong> <span className="tn-foot">ID {place.id}</span></p>
      <p className="tn-note tn-tone-red">
        This hides the place from the Places list, the map, daily summaries and future arrival detection, along with
        its {place.visit_count} visit{place.visit_count !== 1 ? 's' : ''}{dur ? ` (${dur} in total)` : ''} and{' '}
        {subCount === null ? '…' : subCount} sub-place{subCount === 1 ? '' : 's'}.
      </p>
      <p className="tn-note">Nothing is erased from the database and it can be restored, but there is no restore button yet.</p>
      <Check label="I understand the above and want to delete this place." checked={understood} onChange={setUnderstood} />
      <Field label={`Type the place ID (${place.id}) to confirm`} value={typed} onChange={e => setTyped(e.target.value)}
        inputMode="numeric" autoComplete="off" />
      {error && <p className="tn-note tn-tone-red" role="alert">{error}</p>}
      <div className="tn-actions">
        <Button kind="danger" onClick={confirmDelete} disabled={!canDelete}>{busy ? 'Deleting…' : 'Delete place'}</Button>
        <Button kind="plain" onClick={onClose} disabled={busy}>Cancel</Button>
      </div>
    </Sheet>
  )
}
