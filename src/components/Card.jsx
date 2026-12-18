export function Card({ title, children, style, className = '' }) {
  return (
    <div className={`card ${className}`.trim()} style={style}>
      {title && <div className="card-title">{title}</div>}
      {children}
    </div>
  )
}
