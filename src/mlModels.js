// The location models in the plan, in build order. A model's row comes from ml_model_status once it has run;
// until then it shows as not built.
export const LOCATION_MODELS = [
  { model: 'loc_novelty', name: 'Movement novelty' },
  { model: 'loc_routine', name: 'Routine and surprise' },
  { model: 'loc_place_clusters', name: 'Place clustering' },
  { model: 'loc_place_types', name: 'Place types' },
  { model: 'loc_transport', name: 'Transport mode' },
  { model: 'loc_phases', name: 'Learned trip phases' },
  { model: 'loc_phases', name: 'Trip phases' },
  { model: 'loc_settling', name: 'Settling in and jet lag' },
  { model: 'loc_destinations', name: 'Destination profiles' },
  { model: 'loc_embeddings', name: 'Day embeddings and day types' },
]

export const MODE_BADGE = { off: 'badge-dim', shadow: 'badge-yellow', live: 'badge-green' }

/** One row per planned model, plus any model with a status row the list does not know yet. */
export function modelRows(status = []) {
  const byName = new Map(status.map((s) => [s.model, s]))
  const planned = LOCATION_MODELS.map((m) => ({ ...m, built: byName.has(m.model), ...byName.get(m.model) }))
  const known = new Set(LOCATION_MODELS.map((m) => m.model))
  return [...planned, ...status.filter((s) => !known.has(s.model)).map((s) => ({ ...s, name: s.model, built: true }))]
}

const num = (v) => (v == null ? '—' : String(Math.round(v * 1000) / 1000))

/** The model's score beside the simple method's. */
export function scoreLabel(row) {
  if (!row.built) return '—'
  if (row.model_score == null && row.simple_score == null) return 'Not scored'
  return `${num(row.model_score)} vs ${num(row.simple_score)} simple (${row.metric})`
}
