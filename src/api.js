/**
 * Thin fetch wrapper.
 * - Always sends cookies (credentials: 'include')
 * - Redirects to /login on 401
 * - Dispatches 'backend:offline' on network failure (after one quiet retry for reads) and
 *   'session:expired' when the edge login redirect comes back (Cloudflare Access session ended)
 *
 * VITE_API_BASE_URL: set this in CF Pages (or .env.local) to point at the
 * external Flask backend, e.g. https://dashboard-api.example.com
 */

import { DEMO } from './demo'
import { classifyDemoResponse } from './demoErrors'
import { shouldRedirectToLogin } from './loginRedirect'
import { isSessionRedirect } from './connection'

export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? ''

// Every address the browser itself opens (event streams, downloads) must go through here so the demo build,
// whose API lives on another host, reaches the right server.
export const apiUrl = (path) => API_BASE + path
export const openEventSource = (path) => new EventSource(apiUrl(path), { withCredentials: true })

// Every write carries this header. The server refuses writes without it, which stops another website from
// making the browser send a forged form POST with the login cookie attached (cross-site request forgery).
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export async function apiFetch(url, options = {}) {
  let resp
  const headers = new Headers(options.headers || {})
  if (!SAFE_METHODS.has((options.method || 'GET').toUpperCase())) headers.set('X-Requested-With', 'XMLHttpRequest')
  // redirect: 'manual' turns the edge's login redirect (Cloudflare Access session expired) into an
  // 'opaqueredirect' answer instead of a blocked cross-origin follow that looks like an outage.
  const send = () => fetch(API_BASE + url, { credentials: 'include', redirect: 'manual', ...options, headers })
  try {
    resp = await send()
  } catch (e) {
    // A request the page stopped itself (AbortController) is not an outage: pass it on untouched.
    if (options.signal?.aborted || e?.name === 'AbortError') throw e
    // A read that fails once is retried once, quietly: a tab waking from sleep or a one-second tunnel blip.
    if (SAFE_METHODS.has((options.method || 'GET').toUpperCase())) {
      await new Promise(r => setTimeout(r, 800))
      try { resp = await send() } catch (_) { resp = null }
    }
    if (!resp) {
      window.dispatchEvent(new CustomEvent('backend:offline', { detail: { reason: String(e?.message || e), path: url } }))
      throw new Error('Backend unreachable')
    }
  }
  if (isSessionRedirect(resp)) {
    window.dispatchEvent(new CustomEvent('session:expired'))
    throw new Error('Session expired')
  }
  if (DEMO && [401, 403, 429].includes(resp.status)) {
    const body = await resp.clone().json().catch(() => null)
    const found = classifyDemoResponse(resp.status, body)
    if (found) {
      window.dispatchEvent(new CustomEvent('demo:' + found.type, { detail: found }))
      if (found.type !== 'read_only') throw new Error('Demo: ' + found.type)   // read_only: let the page show the server's message too
      return resp
    }
  }
  if (resp.status === 401) {
    // Already on the login page: reloading it would loop. The caller just sees the error.
    if (shouldRedirectToLogin(window.location.pathname)) window.location.href = '/login'
    throw new Error('Unauthorized')
  }
  return resp
}

export async function apiJson(url, options = {}) {
  const resp = await apiFetch(url, options)
  return resp.json()
}
