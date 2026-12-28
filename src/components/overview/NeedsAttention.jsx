import { Link } from 'react-router-dom'
import { Card } from '../Card'
import { withWeekdays } from '../../time'

const DOT = { bad: 'var(--red)', warn: 'var(--yellow)' }

/** What needs a look right now, worst first. `items` comes from /api/v1/overview/cards; `ready` is false until the data is in. */
export default function NeedsAttention({ items, ready }) {
  return (
    <>
      <div style={{ marginBottom: 8 }}><span className="card-title">Needs attention</span></div>
      <Card style={{ marginBottom: 24 }}>
        {!ready && <span className="dim">Checking…</span>}
        {ready && items.length === 0 && (
          <span style={{ color: 'var(--green)', fontFamily: 'var(--mono)', fontSize: 13 }}>
            <span aria-hidden style={{ marginRight: 8 }}>●</span>All clear
          </span>
        )}
        {ready && items.length > 0 && (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {items.map((it) => {
              const inner = (
                <>
                  <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: DOT[it.severity], display: 'inline-block', flexShrink: 0 }} />
                  <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{it.severity}</span>
                  <span style={{ flex: 1 }}>{withWeekdays(it.text)}</span>
                  <span className="dim" aria-hidden>→</span>
                </>
              )
              const style = { display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-hi)', textDecoration: 'none', fontSize: 13 }
              return (
                <li key={it.key}>
                  {it.link.startsWith('#')
                    ? <a href={it.link} style={style}>{inner}</a>
                    : <Link to={it.link} style={style}>{inner}</Link>}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </>
  )
}
