import { useCallback, useEffect, useRef, useState } from 'react'
import { useTime } from '../../contexts/TimeContext'
import { COMMENT_MAX, attachLightboxKeys, commentForm } from '../../photoComment'
import { describePhoto } from '../../photoDescription'
import { Button, Check } from '../../ui'
import { useNotice } from './Notice'
import { fullUrl, send, thumbUrl } from './journalUtils'

/**
 * Full-size viewer with previous and next (buttons and arrow keys). With `onChanged`, also Hide / Unhide, Delete, the
 * comment and the AI description. Hide keeps the file but keeps the photo out of galleries, Trevor and any release;
 * Delete removes the files for good (a tombstone stops the phone re-uploading it).
 */
function Lightbox({ photos, index, onIndex, onClose, tz, onChanged }) {
  const { fmt } = useTime()
  const [busy, setBusy] = useState(false)
  const [notice, notify] = useNotice()
  const dialog = useRef(null)
  const p = photos[index]

  useEffect(() => {
    const d = dialog.current
    d.showModal()
    return () => d.close()
  }, [])
  const go = useCallback((by) => onIndex((index + by + photos.length) % photos.length), [index, photos.length, onIndex])
  useEffect(() => attachLightboxKeys(window, {
    onPrev: () => go(-1), onNext: () => go(1), onClose, onBlur: (el) => el?.blur?.(),
  }), [go, onClose])

  // The comment being edited; reset whenever another photo is shown.
  const [draft, setDraft] = useState(null)
  const [draftShared, setDraftShared] = useState(null)
  useEffect(() => { setDraft(null); setDraftShared(null) }, [p?.id])

  if (!p) return null
  const form = commentForm(p, draft, draftShared)
  const desc = describePhoto(p)

  async function act(method, path, body, done) {
    setBusy(true)
    try {
      await send(path, method, body)
      notify(done)
      onChanged?.()
      if (method === 'DELETE') { if (photos.length > 1) onIndex(Math.min(index, photos.length - 2)); else onClose() }
      return true
    } catch (e) { notify(`Failed: ${e.message}`, true); return false } finally { setBusy(false) }
  }

  async function saveComment() {
    const ok = await act('POST', `/api/photos/${p.id}/comment`, { comment: form.text.trim(), trevor_visible: form.shared },
      form.text.trim() ? 'Comment saved.' : 'Comment removed.')
    if (ok) { setDraft(null); setDraftShared(null) }
  }

  const remove = () => {
    if (window.confirm('Delete this photo? The stored copy is removed and it will not be uploaded again. Your phone keeps the original.')) {
      act('DELETE', `/api/photos/${p.id}`, undefined, 'Deleted.')
    }
  }

  return (
    <dialog ref={dialog} className="tn-ui tn-lightbox" data-theme="dark" aria-label="Photo"
      onCancel={(e) => { if (e.target !== dialog.current) return; e.preventDefault(); onClose() }}
      onClick={(e) => { e.stopPropagation() }}>
      <div className="tn-lightbox-body">
        <div className="tn-lightbox-top">
          <span className="tn-foot">
            {index + 1} / {photos.length} · {fmt(p.taken_at, { tz, dateless: true })}
            {onChanged && p.latitude == null ? ' · no location' : ''}{p.hidden ? ' · hidden' : ''}
          </span>
          <Button kind="plain" onClick={onClose}>Close</Button>
        </div>
        <img key={p.id} src={fullUrl(p.id)} alt={desc?.text || 'Photo'} className={p.hidden ? 'tn-dim-img' : undefined} />
        <div className="tn-actions">
          <Button kind="tinted" onClick={() => go(-1)} disabled={photos.length < 2} aria-label="Previous photo">‹</Button>
          <Button kind="tinted" onClick={() => go(1)} disabled={photos.length < 2} aria-label="Next photo">›</Button>
          {onChanged && (
            <>
              <Button kind="tinted" disabled={busy} onClick={() => act('POST', `/api/photos/${p.id}/hide`, { hidden: !p.hidden },
                p.hidden ? 'Unhidden.' : 'Hidden from galleries, Trevor and any release.')}>{p.hidden ? 'Unhide' : 'Hide'}</Button>
              <Button kind="danger" disabled={busy} onClick={remove}>Delete</Button>
            </>
          )}
        </div>
        {desc && (desc.text || desc.note || desc.queued || onChanged) && (
          <section className="tn-card tn-lightbox-part" data-testid="photo-description">
            <h3 className="tn-headline">AI description{desc.version ? ` · ${desc.version}` : ''}</h3>
            {desc.text ? <p className="tn-entry-text">{desc.text}</p> : desc.note ? <p className="tn-foot">{desc.note}</p> : null}
            {desc.keywords.length > 0 && <p className="tn-foot">{desc.keywords.join(' · ')}</p>}
            {desc.queuedNote && <p className="tn-note tn-tone-orange">{desc.queuedNote}</p>}
            {onChanged && desc.canQueue && (
              <div className="tn-actions">
                <Button kind="tinted" disabled={busy} onClick={() => act('POST', `/api/photos/${p.id}/redescribe`, { queued: !desc.queued },
                  desc.queued ? 'Cancelled.' : 'Queued: it will be described again at the next PC run.')}>{desc.buttonLabel}</Button>
              </div>
            )}
          </section>
        )}
        {onChanged ? (
          <section className="tn-card tn-lightbox-part">
            <label className="tn-field">
              Comment
              <textarea value={form.text} maxLength={COMMENT_MAX} rows={3} placeholder="Add a comment about this photo…"
                onChange={(e) => setDraft(e.target.value)} disabled={busy} />
            </label>
            <Check label="Trevor can read this comment" checked={form.shared} onChange={setDraftShared} disabled={busy || !form.canShare} />
            <p className="tn-foot">{form.shareNote} {form.remaining} characters left.</p>
            <div className="tn-actions">
              <Button disabled={busy || !form.dirty || form.tooLong} onClick={saveComment}>Save comment</Button>
            </div>
          </section>
        ) : (p.comment ? <p className="tn-entry-text">{p.comment}</p> : null)}
      </div>
      {notice}
    </dialog>
  )
}

/** Thumbnail grid of a day's stored photos; pick one to open the viewer. */
export function PhotoGallery({ photos, tz, onChanged }) {
  const [open, setOpen] = useState(null)
  const shown = photos.filter((p) => p.has_file)
  if (!shown.length) return null
  return (
    <>
      <div className="tn-gallery">
        {shown.map((p, i) => (
          <button key={p.id} type="button" onClick={() => setOpen(i)} aria-label={`Open photo ${i + 1}${p.hidden ? ' (hidden)' : ''}`}>
            <img src={thumbUrl(p.id)} alt="" loading="lazy" className={p.hidden ? 'tn-dim-img' : undefined} />
          </button>
        ))}
      </div>
      {open != null && <Lightbox photos={shown} index={open} onIndex={setOpen} onClose={() => setOpen(null)} tz={tz} onChanged={onChanged} />}
    </>
  )
}

/** Small strip for the interview: the first thumbnails, with the viewer over all of them (look only). */
export function PhotoStrip({ photos, tz, max = 12 }) {
  const [open, setOpen] = useState(null)
  if (!photos.length) return null
  return (
    <>
      <div className="tn-thumbs">
        {photos.slice(0, max).map((p, i) => (
          <button key={p.id} type="button" onClick={() => setOpen(i)} aria-label={`Open photo ${i + 1}`}>
            <img src={thumbUrl(p.id)} alt="" loading="lazy" />
          </button>
        ))}
        {photos.length > max && <small>+{photos.length - max}</small>}
      </div>
      {open != null && <Lightbox photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} tz={tz} />}
    </>
  )
}
