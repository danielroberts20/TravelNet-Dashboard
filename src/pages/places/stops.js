/** Map points for a place's stops; the label (the place's own date) is what a click on the dot shows. */
export function stopPoints(stops, timeZone) {
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: timeZone || undefined })
  return stops.map(s => {
    const mins = s.minutes >= 60 ? `${Math.floor(s.minutes / 60)}h ${s.minutes % 60}m` : `${s.minutes} min`
    return { latitude: s.latitude, longitude: s.longitude, label: `${day.format(new Date(s.from))}, ${mins}` }
  })
}
