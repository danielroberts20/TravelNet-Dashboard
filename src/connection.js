// Pure helpers (no Vite env, so Node tests can import them) for telling apart the three ways the Dashboard can
// lose its backend: the Cloudflare Access session expired, the API is really unreachable, or it was a blip.
//
// When the Cloudflare Access session has expired, the edge answers every request with a 302 to its login page on
// another host. fetch() follows that, the browser blocks it (no CORS header) and the call throws, which used to
// look exactly like an outage. With redirect: "manual" the same answer arrives as an "opaqueredirect" instead.

export const isSessionRedirect = (resp) => !!resp && resp.type === "opaqueredirect"

// Ask the unauthenticated /healthz route. Returns "ok", "expired" (edge login redirect) or "down".
export async function probeBackend(fetchImpl, base = "", timeoutMs = 4000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const resp = await fetchImpl(base + "/healthz", {
      cache: "no-store", credentials: "include", redirect: "manual", signal: controller.signal,
    })
    if (isSessionRedirect(resp)) return "expired"
    return resp.ok ? "ok" : "down"
  } catch (_) {
    return "down"
  } finally {
    clearTimeout(timer)
  }
}

// Confirm an outage before showing it: a one-off failure (a tab waking from sleep, a tunnel blip of a second or
// two) must not blank the page. Returns "ok" | "expired" | "down" after up to `attempts` probes, `gapMs` apart.
export async function confirmOutage(probe, { attempts = 3, gapMs = 2000, sleep = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
  let last = "down"
  for (let i = 0; i < attempts; i++) {
    last = await probe()
    if (last !== "down") return last
    if (i < attempts - 1) await sleep(gapMs)
  }
  return last
}
