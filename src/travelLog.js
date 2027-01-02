// The travel log: how a journey's mode is named and coloured, what is drawn on the map, and the day's totals.
// Pure, so it is tested.

// `color` is for the map line, `tone` for the pill beside a journey.
export const MODES = {
  walk: { label: 'Walk', color: '#34c759', tone: 'green' },
  run: { label: 'Run', color: '#ff375f', tone: 'pink' },
  cycle: { label: 'Cycle', color: '#00d2e0', tone: 'teal' },
  car: { label: 'Car or taxi', color: '#ff9230', tone: 'orange' },
  bus: { label: 'Bus', color: '#ffd60a', tone: 'orange' },
  train: { label: 'Train, tram or tube', color: '#6d7cff', tone: 'indigo' },
  boat: { label: 'Boat or ferry', color: '#64d2ff', tone: 'blue' },
  flight: { label: 'Flight', color: '#0091ff', tone: 'blue' },
  mixed: { label: 'More than one', color: '#da8fff', tone: 'indigo' },
  road: { label: 'Vehicle (road or rail)', color: '#c9a27e', tone: 'gray' },
  unknown: { label: 'Not sure', color: '#c7c7cc', tone: 'gray' },
  not_a_journey: { label: 'Not a journey', color: '#636366', tone: 'gray' },
}

export const modeOf = (key) => MODES[key] || MODES.unknown

/** What a journey can be said to be, as on the review card. */
export const CHOICES = ['walk', 'run', 'cycle', 'car', 'bus', 'train', 'boat', 'flight', 'mixed', 'not_a_journey']
export const MIXABLE = CHOICES.filter((c) => c !== 'mixed' && c !== 'not_a_journey')

const SOURCES = { label: 'your answer', model: "the model's guess", rule: 'guessed from speed' }

export const modeText = (j) => (j.mode === 'mixed' && j.modes?.length
  ? j.modes.map((m) => modeOf(m).label).join(' + ') : modeOf(j.mode).label)
export const sourceText = (j) => (j.correctable ? SOURCES[j.source] || '' : 'from your flight records')

/** A guess that can be kept as it is: one of the choices. "More than one" needs the ways ticked, and "road" or
 *  "not sure" say nothing to confirm. */
export const keepable = (j) => j.correctable && j.source !== 'label' && j.mode !== 'mixed' && CHOICES.includes(j.mode)

/** The owner has answered for it. A flight comes from his records, so there is nothing left to say. */
export const confirmed = (j) => !j.correctable || j.source === 'label'

export const keyOf = (j) => `${j.start_ts}|${j.end_ts}`

export const km = (metres) => (metres == null ? '—' : `${(metres / 1000).toLocaleString('en-GB', {
  maximumFractionDigits: metres < 10000 ? 1 : 0 })} km`)

export function duration(mins) {
  const total = Math.round(mins || 0)
  return total < 60 ? `${total} min` : `${Math.floor(total / 60)} h ${total % 60} min`
}

export const timeText = (j) => `${j.start} to ${j.end}${j.days_later ? ` (+${j.days_later} day${j.days_later > 1 ? 's' : ''})` : ''}`

/** Distance and time by mode, longest first. "Not a journey" is not travel, so it is left out. */
export function totals(journeys) {
  const by = new Map()
  for (const j of journeys) {
    if (j.mode === 'not_a_journey') continue
    const t = by.get(j.mode) || { mode: j.mode, distance_m: 0, duration_mins: 0, count: 0 }
    t.distance_m += j.distance_m || 0
    t.duration_mins += j.duration_mins || 0
    t.count += 1
    by.set(j.mode, t)
  }
  return [...by.values()].sort((a, b) => b.distance_m - a.distance_m)
}

/**
 * The lines for the map: the day's whole track faint underneath, then each journey in its mode's colour. With one
 * journey picked the others fade and the picked one is drawn last, on top.
 */
export function mapLines(day, picked = null) {
  const base = day.track?.length > 1 ? [{ id: null, coords: day.track, color: '#8e8e93', width: 2, opacity: 0.45 }] : []
  const lines = day.journeys.filter((j) => j.track.length > 1 && j.mode !== 'not_a_journey').map((j) => {
    const key = keyOf(j)
    return { id: key, coords: j.track, color: modeOf(j.mode).color, width: key === picked ? 6 : 4,
             opacity: picked && key !== picked ? 0.35 : 1 }
  })
  return base.concat(lines.sort((a, b) => (a.id === picked) - (b.id === picked)))
}

/** What the map frames: the picked journey, or everything drawn. */
export function fitPoints(day, picked = null) {
  const chosen = day.journeys.find((j) => keyOf(j) === picked)
  if (chosen?.track.length > 1) return chosen.track
  return [...(day.track || []), ...day.journeys.flatMap((j) => j.track)]
}

/** Why the chosen answer cannot be sent yet, or null. */
export function answerProblem(mode, modes) {
  if (!mode) return 'Choose how you travelled.'
  if (mode === 'mixed' && modes.length < 2) return 'Tick at least two.'
  return null
}
