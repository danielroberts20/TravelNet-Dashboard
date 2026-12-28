import { useState } from 'react'
import { API_BASE } from '../api'

export default function Login() {
  const [token, setToken]   = useState('')
  const [error, setError]   = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const resp = await fetch(API_BASE + '/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      if (resp.ok) {
        // A full load, so the trip-time fetch skipped on this page runs now that the cookie is set.
        window.location.assign('/')
      } else {
        const d = await resp.json()
        setError(d.error || 'Invalid token')
      }
    } catch (e) {
      setError('Network error: ' + e.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      background: 'var(--bg)', minHeight: '100vh', width: '100%',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <div style={{
        width: '340px', maxWidth: '90vw', background: 'var(--surface)',
        border: '1px solid var(--border)', borderRadius: '8px', padding: '36px 32px',
      }}>
        <div style={{
          fontFamily: 'var(--mono)', fontSize: '18px',
          fontWeight: 600, color: 'var(--text-hi)', marginBottom: '4px',
        }}>TravelNet</div>
        <div style={{
          fontSize: '12px', letterSpacing: '.1em', textTransform: 'uppercase',
          color: 'var(--text-dim)', marginBottom: '28px',
        }}>Admin Dashboard</div>

        {error && (
          <div style={{
            background: 'var(--red-lo)', border: '1px solid var(--red)',
            color: 'var(--red)', borderRadius: '5px', padding: '9px 12px',
            fontSize: '12px', fontFamily: 'var(--mono)', marginBottom: '16px',
          }}>{error}</div>
        )}

        <form onSubmit={handleSubmit}>
          <label htmlFor="token-input" style={{
            fontSize: '11px', color: 'var(--text-dim)', display: 'block',
            marginBottom: '6px', letterSpacing: '.06em', textTransform: 'uppercase',
          }}>Token</label>
          <input
            id="token-input"
            type="password"
            value={token}
            onChange={e => setToken(e.target.value)}
            autoComplete="current-password"
            style={{ marginBottom: '16px' }}
          />
          <button
            type="submit"
            disabled={loading}
            style={{
              width: '100%', background: 'var(--accent)', color: '#fff',
              border: 'none', borderRadius: '6px', padding: '12px 10px',
              minHeight: '44px',
              fontFamily: 'var(--mono)', fontSize: '13px', fontWeight: 500,
              cursor: loading ? 'not-allowed' : 'pointer', letterSpacing: '.04em',
              opacity: loading ? 0.7 : 1,
            }}
          >
            {loading ? 'Checking…' : 'Enter'}
          </button>
        </form>

        <p style={{
          fontSize: '11px', color: 'var(--text-dim)',
          textAlign: 'center', marginTop: '16px',
        }}>This device stays signed in. See Config for the list.</p>
      </div>
    </div>
  )
}
