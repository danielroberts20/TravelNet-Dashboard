/** A section that starts closed: the title row is the toggle. Uses the native details element, so it works without script and is keyboard accessible. */
export default function Collapsible({ title, hint, children }) {
  return (
    <details style={{ marginBottom: 24 }}>
      <summary style={{ cursor: 'pointer', userSelect: 'none', marginBottom: 8, display: 'flex', alignItems: 'baseline', gap: 12 }}>
        <span className="card-title">{title}</span>
        {hint && <span className="dim" style={{ fontSize: 11, fontFamily: 'var(--mono)' }}>{hint}</span>}
      </summary>
      <div style={{ marginTop: 8 }}>{children}</div>
    </details>
  )
}
