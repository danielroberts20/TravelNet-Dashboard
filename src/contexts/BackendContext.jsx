import { createContext, useContext, useState, useEffect, useRef, useCallback } from "react"
import { API_BASE } from "../api"
import { probeBackend, confirmOutage } from "../connection"

const Ctx = createContext(null)
const RECOVERY_POLL_MS = 5000

// state: "ok" | "offline" (API really unreachable) | "expired" (Cloudflare Access session ended).
// A single failed request does not flip the page: it is confirmed with /healthz first, and the page recovers by
// itself once the backend answers again (or when the tab becomes visible again).
export function BackendProvider({ children }) {
  const [state, setState]   = useState("ok")
  const [detail, setDetail] = useState(null)   // { reason, path, at } of the failure that tripped it
  const checking = useRef(false)

  const probe = useCallback(() => probeBackend((u, o) => fetch(u, o), API_BASE), [])

  const check = useCallback(async (d) => {
    if (checking.current) return
    checking.current = true
    try {
      const result = await confirmOutage(probe)
      if (result === "ok") { setState("ok"); setDetail(null); return }
      setDetail(d || null)
      setState(result === "expired" ? "expired" : "offline")
    } finally { checking.current = false }
  }, [probe])

  useEffect(() => {
    const onOffline = (e) => check({ reason: e.detail?.reason || "network error", path: e.detail?.path, at: Date.now() })
    const onExpired = () => { setDetail({ reason: "session expired", at: Date.now() }); setState("expired") }
    window.addEventListener("backend:offline", onOffline)
    window.addEventListener("session:expired", onExpired)
    return () => {
      window.removeEventListener("backend:offline", onOffline)
      window.removeEventListener("session:expired", onExpired)
    }
  }, [check])

  // While showing the offline card, look again every few seconds and when the tab comes back to the front.
  useEffect(() => {
    if (state !== "offline") return
    const again = async () => {
      const r = await probe()
      if (r === "ok") { setState("ok"); setDetail(null) } else if (r === "expired") setState("expired")
    }
    const id = setInterval(again, RECOVERY_POLL_MS)
    const onVisible = () => { if (document.visibilityState === "visible") again() }
    document.addEventListener("visibilitychange", onVisible)
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVisible) }
  }, [state, probe])

  const retry = useCallback(() => { setState("ok"); setDetail(null) }, [])

  return (
    <Ctx.Provider value={{ offline: state === "offline", expired: state === "expired", detail, retry }}>
      {children}
    </Ctx.Provider>
  )
}

export function useBackend() { return useContext(Ctx) }
