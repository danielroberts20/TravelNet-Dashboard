import { Component, Suspense } from 'react'

// Around every lazily loaded page: a loading line while its file arrives, and a reload button if it cannot be
// shown. `path` clears the error on navigation without remounting pages that stay on screen (hub tabs).
export default class PageBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidUpdate(prev) {
    if (this.state.failed && prev.path !== this.props.path) this.setState({ failed: false })
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="card" style={{ maxWidth: 440, margin: '20vh auto', textAlign: 'center' }}>
          <p style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 18 }}>This page could not be loaded.</p>
          <button className="btn btn-ghost" onClick={() => window.location.reload()} style={{ margin: '0 auto' }}>
            ↺ Reload
          </button>
        </div>
      )
    }
    return (
      <Suspense fallback={<div style={{ padding: 24, color: 'var(--text-dim)', fontSize: 13 }}>Loading…</div>}>
        {this.props.children}
      </Suspense>
    )
  }
}
