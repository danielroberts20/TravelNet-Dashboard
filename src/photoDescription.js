// What the photo viewer says about a photo's AI description (pure, so node:test can run it).
// A photo carries: description (text, only when the current result is ok), description_status, description_keywords,
// description_version, redescribe_queued. Photos from the interview strip carry only `description`.

const STATUS_NOTE = {
  flagged: 'A description was written but held back for a check.',
  skipped_burst: 'Skipped: it is almost the same moment as a nearby photo that was described.',
  error: 'The last attempt to describe this photo failed.',
}

export function describePhoto(p) {
  if (!p) return null
  const text = p.description ? String(p.description) : null
  const keywords = Array.isArray(p.description_keywords) ? p.description_keywords : []
  const queued = p.redescribe_queued === true
  const status = p.description_status || null
  return {
    text,
    keywords,
    version: p.description_version || null,
    queued,
    note: text ? null : (queued ? null : (STATUS_NOTE[status] || 'Not described yet.')),
    // A stored, visible photo can be queued; the button flips between asking and cancelling.
    canQueue: p.has_file !== 0 && p.has_file !== false && !p.hidden,
    buttonLabel: queued ? 'Cancel re-describe' : (text ? 'Describe again at the next PC run' : 'Describe at the next PC run'),
    queuedNote: queued ? 'Will be described again the next time the PC describes photos (weekly, or when you run it from Prefect).' : null,
  }
}
