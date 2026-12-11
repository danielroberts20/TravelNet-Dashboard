import { useCallback, useEffect, useRef, useState } from 'react'
import { API_BASE, apiFetch } from '../../api'
import { useTime } from '../../contexts/TimeContext'
import { COMMENT_MAX, attachLightboxKeys, commentForm } from '../../photoComment'
import { describePhoto } from '../../photoDescription'

export const thumbUrl = (id) => `${API_BASE}/api/photos/${id}/thumb`
export const fullUrl  = (id) => `${API_BASE}/api/photos/${id}/full`


/**
 * Full-size viewer with previous/next (buttons and arrow keys). With `onChanged`, also Hide / Unhide and Delete
 * per photo: Hide keeps the file but keeps the photo out of galleries, Trevor and any release; Delete removes
 * the files for good (a tombstone stops the phone re-uploading it).
 */
export function Lightbox({ photos, index, onIndex, onClose, tz, onChanged, showToast }) {
  const { fmt } = useTime()
  const hhmm = (iso, zone) => fmt(iso, { tz: zone, dateless: true })
  const [busy, setBusy] = useState(false)
  const p = photos[index]

  const go = useCallback((d) => onIndex((index + d + photos.length) % photos.length), [index, photos.length, onIndex])
  const overlay = useRef(null)
  // Take keyboard focus away from whatever was clicked before (a map, a button) so it cannot keep the arrow keys.
  useEffect(() => { overlay.current?.focus() }, [])
  useEffect(() => attachLightboxKeys(window, {
    onPrev: () => go(-1), onNext: () => go(1), onClose,
    onBlur: (el) => el?.blur?.(),
  }), [go, onClose])

  // The comment being edited; reset whenever another photo is shown.
  const [draft, setDraft] = useState(null)
  const [draftShared, setDraftShared] = useState(null)
  useEffect(() => { setDraft(null); setDraftShared(null) }, [p?.id])
  const form = commentForm(p, draft, draftShared)
  const desc = describePhoto(p)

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

  async function saveComment() {
    setBusy(true)
    try {
      const resp = await apiFetch(`/api/photos/${p.id}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment: form.text.trim(), trevor_visible: form.shared }) })
      if (!resp.ok) { const d = await resp.json().catch(() => ({})); showToast?.(`Failed: ${d?.detail || d?.error || resp.status}`, 'var(--red)'); return }
      showToast?.(form.text.trim() ? 'Comment saved.' : 'Comment removed.', 'var(--green)')
      setDraft(null); setDraftShared(null)
      onChanged?.()
    } catch (e) { showToast?.(`Failed: ${e.message}`, 'var(--red)') }
    finally { setBusy(false) }
  }

  const btn = { background: 'rgba(0,0,0,.55)', border: '1px solid rgba(255,255,255,.25)', color: '#fff', borderRadius: 6,
    padding: '6px 12px', fontFamily: 'var(--mono)', fontSize: 12, cursor: 'pointer' }
  return (
    <div ref={overlay} tabIndex={-1} onClick={(e) => { if (e.target === e.currentTarget) onClose() }} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.92)', zIndex: 800, display: 'flex', outline: 'none',
      flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 16, overflowY: 'auto' }}>
      <img key={p.id} src={fullUrl(p.id)} alt="" style={{ maxWidth: '95vw', maxHeight: onChanged ? '54vh' : '70vh',
        objectFit: 'contain', borderRadius: 4, opacity: p.hidden ? 0.45 : 1 }} />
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
      {desc && (desc.text || desc.note || desc.queued || onChanged) && (
        <div data-testid="photo-description" style={{ width: 'min(560px, 92vw)', color: '#cfd6e8', fontSize: 13,
          border: '1px solid rgba(255,255,255,.18)', borderRadius: 6, padding: '8px 10px', background: 'rgba(255,255,255,.05)' }}>
          <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.05em', opacity: 0.7, marginBottom: 4 }}>
            AI description{desc.version ? ` · ${desc.version}` : ''}
          </div>
          {desc.text ? <div style={{ whiteSpace: 'pre-wrap' }}>{desc.text}</div>
            : desc.note ? <div style={{ opacity: 0.75 }}>{desc.note}</div> : null}
          {desc.keywords.length > 0 && <div style={{ marginTop: 4, opacity: 0.7, fontSize: 11 }}>{desc.keywords.join(' · ')}</div>}
          {desc.queuedNote && <div style={{ marginTop: 4, color: 'var(--yellow)', fontSize: 11 }}>{desc.queuedNote}</div>}
          {onChanged && desc.canQueue && (
            <div style={{ marginTop: 6 }}>
              <button style={btn} disabled={busy} onClick={() => act('POST', `/api/photos/${p.id}/redescribe`, { queued: !desc.queued },
                desc.queued ? 'Cancelled.' : 'Queued: it will be described again at the next PC run.')}>{desc.buttonLabel}</button>
            </div>
          )}
        </div>
      )}
      {onChanged ? (
        <div style={{ width: 'min(560px, 92vw)', display: 'flex', flexDirection: 'column', gap: 6, color: '#cfd6e8', fontSize: 12 }}>
          <textarea value={form.text} maxLength={COMMENT_MAX} rows={2} placeholder="Add a comment about this photo…"
            onChange={(e) => setDraft(e.target.value)} disabled={busy} aria-label="Photo comment"
            style={{ width: '100%', resize: 'vertical', background: 'rgba(255,255,255,.08)', color: '#fff', padding: 8,
              border: '1px solid rgba(255,255,255,.25)', borderRadius: 6, fontFamily: 'inherit', fontSize: 13 }} />
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', opacity: form.canShare ? 1 : 0.55 }}>
              <input type="checkbox" checked={form.shared} disabled={busy || !form.canShare}
                onChange={(e) => setDraftShared(e.target.checked)} />
              Trevor can read this comment
            </label>
            <span className="mono" style={{ opacity: 0.7 }}>{form.remaining} left</span>
            <button style={btn} disabled={busy || !form.dirty || form.tooLong} onClick={saveComment}>Save comment</button>
          </div>
          <div style={{ opacity: 0.75 }}>{form.shareNote}</div>
        </div>
      ) : (p.comment ? <div style={{ maxWidth: 'min(560px, 92vw)', color: '#cfd6e8', fontSize: 13, whiteSpace: 'pre-wrap' }}>{p.comment}</div> : null)}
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
