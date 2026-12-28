// Shared parts of the new design. Pages import from here and keep no styles of their own.
import { Link } from 'react-router-dom'
import Icon from './icons'
import './ui.css'

export { Icon }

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
export const Button = ({ kind = 'filled', children, ...rest }) => (
  <button type="button" className={`tn-btn tn-btn-${kind}`} {...rest}>{children}</button>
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

export const Field = ({ label, ...rest }) => (
  <label className="tn-field">{label}<input type="text" {...rest} /></label>
)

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

// Every insight has this shape: one plain sentence, one picture, then how sure it is, folded away.
export const Insight = ({ sentence, picture, sure, howSure }) => (
  <Card title="Finding" aside={<Pill tone={sure.tone}>{sure.label}</Pill>}>
    <p className="tn-insight-sentence">{sentence}</p>
    {picture}
    <details className="tn-how">
      <summary>How sure is this? <Icon name="chevron" size={16} className="tn-chevron" /></summary>
      <p>{howSure}</p>
    </details>
  </Card>
)

export const StatusLine = ({ tone = 'green', children }) => (
  <p className={`tn-status-line tn-tone-${tone}`}><span className="tn-dot" />{children}</p>
)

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
