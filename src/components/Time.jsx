import { useTime } from '../contexts/TimeContext'

// One stored time in the chosen mode (Local / UTC / Both). In Both, the UTC part is smaller and dimmer; in the other
// modes the other clock is in the tooltip. precision: 'minute' (default) or 'second'; dateless hides the date.
export function Time({ value, precision, dateless, className, style }) {
  const { parts } = useTime()
  const p = parts(value, { precision, dateless })
  return (
    <span className={className} style={style} title={p.title ?? undefined}>
      {p.primary}
      {p.secondary && <span className="time-utc"> · {p.secondary}</span>}
    </span>
  )
}

// The sidebar switch, with a note when this device's clock differs from trip time.
export function TimeModeSwitch() {
  const { mode, setMode, note } = useTime()
  return (
    <div className="time-switch">
      <div className="time-switch-buttons" role="group" aria-label="Show times in">
        {[['local', 'Local'], ['utc', 'UTC'], ['both', 'Both']].map(([m, label]) => (
          <button key={m} type="button" className={mode === m ? 'active' : ''} aria-pressed={mode === m}
                  onClick={() => setMode(m)}>{label}</button>
        ))}
      </div>
      {note && <div className="time-switch-note">{note}</div>}
    </div>
  )
}
