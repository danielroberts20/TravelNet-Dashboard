// Shared parts of the new design. Pages import from here and keep no styles of their own.
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import Icon from './icons'
import './ui.css'

export { Icon }

// A server status word ("ok", "warn", "bad", "unknown") as a colour.
export const STATUS_TONE = { ok: 'green', warn: 'orange', bad: 'red', unknown: 'gray' }

export const Screen = ({ theme, title, subtitle, children }) => (
  <div className="tn-ui" data-theme={theme}>
    <div className="tn-screen">
      <header className="tn-header">
        <h1 className="tn-large-title">{title}</h1>
        {subtitle && <p className="tn-subtitle">{subtitle}</p>}
      </header>
      {children}
    </div>
  </div>
)

// `tone` washes the card with that colour, for the one summary at the top of a page.
export const Card = ({ title, aside, tone, children }) => (
  <section className={tone ? `tn-card tn-card-hero tn-tone-${tone}` : 'tn-card'}>
    {(title || aside) && (
      <div className="tn-card-head">
        <h2 className="tn-headline">{title}</h2>
        {aside}
      </div>
    )}
    {children}
  </section>
)

export const Tile = ({ icon, tone = 'blue' }) => (
  <span className={`tn-tile tn-tone-${tone}`} aria-hidden="true"><Icon name={icon} /></span>
)

export const Pill = ({ tone = 'gray', children }) => <span className={`tn-pill tn-tone-${tone}`}>{children}</span>

export const Stat = ({ icon, tone, label, value, note }) => (
  <div className="tn-card tn-stat">
    <Tile icon={icon} tone={tone} />
    <div className="tn-stat-label">{label}</div>
    <div className="tn-num">{value}</div>
    {note && <div className="tn-foot">{note}</div>}
  </div>
)

// A row is a link or a button only when tapping it does something: `to` a page here, `href` another site.
export const Row = ({ icon, tone, title, sub, value, to, href, onClick }) => {
  const Tag = to ? Link : href ? 'a' : onClick ? 'button' : 'div'
  const target = to ? { to, onClick } : href ? { href, target: '_blank', rel: 'noopener noreferrer' }
    : onClick ? { onClick, type: 'button' } : {}
  return (
    <Tag className="tn-row" {...target}>
      {icon && <Tile icon={icon} tone={tone} />}
      <span className="tn-row-main">
        <span className="tn-row-title">{title}</span>
        {sub && <span className="tn-row-sub">{sub}</span>}
      </span>
      {value && <span className="tn-row-value">{value}</span>}
      {Tag !== 'div' && <Icon name="chevron" size={16} className="tn-chevron" />}
    </Tag>
  )
}

// kind: filled (the main action), tinted, plain, danger
// `tone="trevor"` for a button that asks Trevor, or acts on what Trevor suggested.
export const Button = ({ kind = 'filled', tone, children, ...rest }) => (
  <button type="button" className={`tn-btn tn-btn-${kind}${tone ? ` tn-tone-${tone}` : ''}`} {...rest}>{children}</button>
)

const Choice = ({ className, label, options, value, onChange }) => (
  <div className={className} role="group" aria-label={label}>
    {options.map((o) => (
      <button key={o} type="button" aria-pressed={o === value} onClick={() => onChange(o)}>{o}</button>
    ))}
  </div>
)
export const Segmented = (props) => <Choice className="tn-segmented" {...props} />
export const Chips = (props) => <Choice className="tn-chips" {...props} />

// `as` is 'input' (default), 'textarea' or 'select' (give a select its options as children).
export const Field = ({ label, as: Tag = 'input', ...rest }) => (
  <label className="tn-field">{label}<Tag {...(Tag === 'input' ? { type: 'text' } : {})} {...rest} /></label>
)

export const Check = ({ label, checked, onChange, ...rest }) => (
  <label className="tn-check">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} {...rest} />
    {label}
  </label>
)

// Filters that can be on together. `options` are [{ key, label }]; `on` is a Set of keys.
export const Toggles = ({ label, options, on, onToggle }) => (
  <div className="tn-chips" role="group" aria-label={label}>
    {options.map((o) => (
      <button key={o.key} type="button" aria-pressed={on.has(o.key)} onClick={() => onToggle(o.key)}>{o.label}</button>
    ))}
  </div>
)

// The sections of one destination: links, so each has its own address.
export const SectionTabs = ({ label, tabs }) => {
  const row = useRef(null)
  // On a phone the row is wider than the screen, so bring the open section's tab into view (the row only, not the page).
  // Again when a count arrives, which makes its tab wider.
  const counts = tabs.map((t) => t.badge || 0).join()
  useEffect(() => {
    const nav = row.current
    const open = nav.querySelector('[aria-current="page"]')
    if (open) nav.scrollLeft += open.getBoundingClientRect().right - nav.getBoundingClientRect().right
  }, [counts])
  return (
    <nav ref={row} className="tn-chips tn-tabs" aria-label={label}>
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end>
          {t.label}
          {t.badge > 0 && <span className="tn-badge">{t.badge}</span>}
        </NavLink>
      ))}
    </nav>
  )
}

// A dialog over the page: from the bottom on a phone, in the middle on a desktop. Escape or a tap outside closes it.
export const Sheet = ({ title, onClose, wide, children }) => {
  const ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} className={wide ? 'tn-sheet tn-sheet-wide' : 'tn-sheet'} aria-label={title}
      onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="tn-sheet-body">
        <div className="tn-card-head">
          <h2 className="tn-title-2">{title}</h2>
          <Button kind="plain" onClick={onClose}>Close</Button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export const Switch = ({ label, checked, onChange }) => (
  <div className="tn-switch-row">
    <span>{label}</span>
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="tn-switch" onClick={() => onChange(!checked)}>
      <span />
    </button>
  </div>
)

export const Bar = ({ label, value, share, tone = 'blue' }) => (
  <div className={`tn-tone-${tone}`}>
    <div className="tn-bar-label"><span>{label}</span><span>{value}</span></div>
    <div className="tn-bar" aria-hidden="true"><span style={{ width: `${Math.round(share * 100)}%` }} /></div>
  </div>
)

// One whole split into parts, e.g. a night by sleep stage. `parts` are [{ name, value, tone }].
export const Parts = ({ parts, label }) => (
  <div className="tn-parts" role="img" aria-label={label}>
    {parts.map((p) => <span key={p.name} className={`tn-tone-${p.tone}`} style={{ flexGrow: p.value }} />)}
  </div>
)

export const Legend = ({ items }) => (
  <div className="tn-legend">
    {items.map((i) => <span key={i.label} className={`tn-tone-${i.tone}`}><i />{i.label}</span>)}
  </div>
)

export const Columns = ({ items, tone = 'blue', label }) => {
  const max = Math.max(...items.map((i) => i.value), 1)
  return (
    <div className={`tn-columns tn-tone-${tone}`} role="img" aria-label={label}>
      {items.map((i, n) => (
        <div key={n}>
          <span style={{ height: `${Math.round((i.value / max) * 80)}%` }} />
          <small>{i.label}</small>
        </div>
      ))}
    </div>
  )
}

// A figure for each day (or other even step) as a filled line.
export const Line = ({ values, label, tone = 'blue' }) => {
  const max = Math.max(...values, 1)
  const step = values.length > 1 ? 300 / (values.length - 1) : 0
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(78 - (Math.max(v, 0) / max) * 74).toFixed(1)}`).join(' ')
  return (
    <svg className={`tn-chart tn-line tn-tone-${tone}`} viewBox="0 0 300 80" preserveAspectRatio="none" role="img" aria-label={label}>
      <polygon points={`0,80 ${points} 300,80`} />
      <polyline points={points} />
    </svg>
  )
}

// One place per day: `kind` 'bars' (a day's values stacked from zero) or 'lines'. A day with no values is left
// empty, never drawn as zero, and a `flagged` day gets a mark at the foot. Tapping or dragging over the chart (or the
// arrow keys) shows that day's `text`; to start with it shows the last day that has something.
export const DayChart = ({ kind, series, points, label }) => {
  const [picked, setPicked] = useState(null)
  const last = points.reduce((found, p, i) => (p.values || p.flagged ? i : found), points.length - 1)
  const at = Math.min(picked ?? last, points.length - 1)
  const step = 300 / points.length
  const all = points.flatMap((p) => (p.values ? (kind === 'bars' ? [p.values.reduce((a, b) => a + (b || 0), 0)] : p.values) : []))
    .filter((v) => v != null)
  const top = Math.max(...all, 1)
  const low = all.length ? Math.min(...all) : 0
  const pad = (top - low) * 0.1 + 1
  const y = (v) => 96 - ((v - (low - pad)) / (top + pad - (low - pad))) * 92
  // A line breaks at a gap: each run of days with a value is drawn on its own (one day alone as a short dash).
  const runs = (n) => points.reduce((found, p, i) => {
    const v = p.values?.[n]
    if (v == null) found.push([])
    else found[found.length - 1].push([i * step + step / 2, y(v)])
    return found
  }, [[]]).filter((r) => r.length)
  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect()
    setPicked(Math.max(0, Math.min(points.length - 1, Math.floor(((e.clientX - box.left) / box.width) * points.length))))
  }
  const key = (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!by) return
    e.preventDefault()
    setPicked(Math.max(0, Math.min(points.length - 1, at + by)))
  }
  return (
    <div>
      <svg className="tn-chart tn-days" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label={label}
        tabIndex={0} onPointerDown={move} onPointerMove={(e) => { if (e.pointerType === 'mouse' || e.buttons) move(e) }} onKeyDown={key}>
        <rect className="tn-days-at" x={at * step} y="0" width={step} height="100" />
        {kind === 'bars' && points.map((p, i) => {
          let foot = 100
          return (p.values || []).map((v, n) => {
            const h = ((v || 0) / top) * 96
            foot -= h
            return h > 0 && <rect key={`${p.day}-${n}`} className={`tn-tone-${series[n].tone}`} x={i * step + step * 0.12} y={foot} width={step * 0.76} height={h} />
          })
        })}
        {kind === 'lines' && series.map((one, n) => runs(n).map((r, i) => (
          <polyline key={`${one.key}-${i}`} className={`tn-tone-${one.tone}`}
            points={(r.length > 1 ? r : [[r[0][0] - step * 0.3, r[0][1]], [r[0][0] + step * 0.3, r[0][1]]]).map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ')} />
        )))}
        {points.map((p, i) => p.flagged && <rect key={p.day} className="tn-tone-orange" x={i * step + step * 0.12} y="94" width={step * 0.76} height="6" />)}
      </svg>
      <p className="tn-foot" aria-live="polite">{points[at]?.text}</p>
    </div>
  )
}

// A part of a card that opens on demand. `note` sits beside the heading, so it shows while the part is closed.
export const Fold = ({ label, note, open, children }) => (
  <details className="tn-how" open={open || undefined}>
    <summary>
      <span>{label}{note && <span className="tn-how-note">{note}</span>}</span>
      <Icon name="chevron" size={16} className="tn-chevron" />
    </summary>
    {children}
  </details>
)

// Every insight has this shape: one plain sentence, one picture, then how sure it is, folded away.
export const Insight = ({ title = 'Finding', sentence, picture, sure, note, howSure }) => (
  <Card title={title} aside={sure && <Pill tone={sure.tone}>{sure.label}</Pill>}>
    <p className="tn-insight-sentence">{sentence}</p>
    {picture}
    <Fold label="How sure is this?" note={note}>{typeof howSure === 'string' ? <p>{howSure}</p> : howSure}</Fold>
  </Card>
)

// `to` makes the whole line a link, for a line that reports a problem.
export const StatusLine = ({ tone = 'green', to, children }) => {
  const line = <><span className="tn-dot" />{children}</>
  return to
    ? <Link to={to} className={`tn-status-line tn-status-link tn-tone-${tone}`}>{line}<Icon name="chevron" size={16} className="tn-chevron" /></Link>
    : <p className={`tn-status-line tn-tone-${tone}`}>{line}</p>
}

export const Skeleton = ({ width = '100%' }) => <div className="tn-skeleton" style={{ width }} />

export const Empty = ({ title, children }) => (
  <div className="tn-empty">
    <p className="tn-headline">{title}</p>
    <p className="tn-foot">{children}</p>
  </div>
)

export const TabBar = ({ items, value, onChange }) => (
  <div className="tn-tabbar" role="navigation" aria-label="Main">
    {items.map((i) => (
      <button key={i.label} type="button" aria-current={i.label === value ? 'page' : undefined} onClick={() => onChange(i.label)}>
        <Icon name={i.icon} />{i.label}
      </button>
    ))}
  </div>
)
