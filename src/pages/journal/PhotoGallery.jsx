import { useCallback, useEffect, useState } from 'react'
import { API_BASE, apiFetch } from '../../api'

export const thumbUrl = (id) => `${API_BASE}/api/photos/${id}/thumb`
export const fullUrl  = (id) => `${API_BASE}/api/photos/${id}/full`

const hhmm = (iso, tz) => new Date(iso).toLocaleTimeString('en-GB',
  { hour: '2-digit', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) })

/**
 * Full-size viewer with previous/next (buttons and arrow keys). With `onChanged`, also Hide / Unhide and Delete
 * per photo: Hide keeps the file but keeps the photo out of galleries, Trevor and any release; Delete removes
 * the files for good (a tombstone stops the phone re-uploading it).
 */
export function Lightbox({ photos, index, onIndex, onClose, tz, onChanged, showToast }) {
  const [busy, setBusy] = useState(false)
  const p = photos[index]

  const go = useCallback((d) => onIndex((index + d + photos.length) % photos.length), [index, photos.length, onIndex])
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') go(1)
      else if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, onClose])

  if (!p) return null

  async function act(method, path, body, ok) {
    setBusy(true)
    try {
      const resp = await apiFetch(path, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      if (!resp.ok) { const d = await resp.json().catch(() => ({})); showToast?.(`Failed: ${d?.detail || d?.error || resp.status}`, 'var(--red)'); return }
      showToast?.(ok, 'var(--green)')
      onChanged?.()
      if (method === 'DELETE') { photos.length > 1 ? onIndex(Math.min(index, photos.length - 2)) : onClose() }
    } catch (e) { showToast?.(`Failed: ${e.message}`, 'var(--red)') }
    finally { setBusy(false) }
  }

  const btn = { background: 'rgba(0,0,0,.55)', border: '1px solid rgba(255,255,255,.25)', color: '#fff', borderRadius: 6,
    padding: '6px 12px', fontFamily: 'var(--mono)', fontSize: 12, cursor: 'pointer' }
  return (
    <div onClick={(e) => { if (e.target === e.currentTarget) onClose() }} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.92)', zIndex: 800, display: 'flex',
      flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 16 }}>
      <img key={p.id} src={fullUrl(p.id)} alt="" style={{ maxWidth: '95vw', maxHeight: '78vh', objectFit: 'contain',
        borderRadius: 4, opacity: p.hidden ? 0.45 : 1 }} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', color: '#cfd6e8', fontSize: 12 }}>
        <button style={btn} onClick={() => go(-1)} disabled={photos.length < 2}>←</button>
        <span className="mono">{index + 1} / {photos.length} · {hhmm(p.taken_at, tz)}{p.latitude == null ? ' · no location' : ''}{p.hidden ? ' · hidden' : ''}</span>
        <button style={btn} onClick={() => go(1)} disabled={photos.length < 2}>→</button>
        {onChanged && <>
          <button style={btn} disabled={busy} onClick={() => act('POST', `/api/photos/${p.id}/hide`, { hidden: !p.hidden },
            p.hidden ? 'Unhidden.' : 'Hidden from galleries, Trevor and any release.')}>{p.hidden ? 'Unhide' : 'Hide'}</button>
          <button style={{ ...btn, borderColor: 'var(--red)', color: '#ff8a8a' }} disabled={busy} onClick={() => {
            if (window.confirm('Delete this photo? The stored copy is removed and it will not be uploaded again. Your phone keeps the original.'))
              act('DELETE', `/api/photos/${p.id}`, null, 'Deleted.')
          }}>Delete</button>
        </>}
        <button style={btn} onClick={onClose}>Close</button>
      </div>
    </div>
  )
}

/** Thumbnail grid of a day's stored photos; click for the lightbox. `photos` need {id, taken_at, has_file, hidden}. */
export function PhotoGallery({ photos, tz, onChanged, showToast }) {
  const [open, setOpen] = useState(null)
  const shown = photos.filter(p => p.has_file)
  const pending = photos.length - shown.length
  if (!photos.length) return null
  return (
    <>
      {shown.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 6 }}>
          {shown.map((p, i) => (
            <img key={p.id} src={thumbUrl(p.id)} alt="" loading="lazy" onClick={() => setOpen(i)}
              style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 4, cursor: 'pointer',
                border: '1px solid var(--border)', opacity: p.hidden ? 0.4 : 1 }} />
          ))}
        </div>
      )}
      {pending > 0 && <div className="dim" style={{ fontSize: 11, marginTop: 6 }}>
        {pending} photo{pending === 1 ? '' : 's'} from this day not uploaded yet.
      </div>}
      {open != null && <Lightbox photos={shown} index={open} onIndex={setOpen} onClose={() => setOpen(null)}
        tz={tz} onChanged={onChanged} showToast={showToast} />}
    </>
  )
}

/** Small strip for the interview chat and cards: first thumbnails, click for the lightbox over all of them. */
export function PhotoStrip({ photos, tz, size = 56, max = 12 }) {
  const [open, setOpen] = useState(null)
  if (!photos.length) return null
  return (
    <>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
        {photos.slice(0, max).map((p, i) => (
          <img key={p.id} src={thumbUrl(p.id)} alt="" loading="lazy" onClick={(e) => { e.stopPropagation(); setOpen(i) }}
            style={{ width: size, height: size, objectFit: 'cover', borderRadius: 4, cursor: 'pointer', border: '1px solid var(--border)' }} />
        ))}
        {photos.length > max && <span className="dim" style={{ fontSize: 11 }}>+{photos.length - max}</span>}
      </div>
      {open != null && <Lightbox photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} tz={tz} />}
    </>
  )
}
