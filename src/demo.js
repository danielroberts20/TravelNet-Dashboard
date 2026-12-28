// Demo build switches (see .env.demo). In the real Dashboard build none of these are set, so DEMO is false and
// nothing in the app behaves differently.
export const DEMO = import.meta.env.VITE_DEMO === '1'
export const TURNSTILE_SITEKEY = import.meta.env.VITE_TURNSTILE_SITEKEY ?? ''
export const DOCS_LINK = import.meta.env.VITE_DOCS_URL ?? ''
// The sidebar Watchdog link: the demo build points it at its own static demo page.
// The real build asks the server for its links instead (see links.js), so no private address is in the code.
export const WATCHDOG_URL = import.meta.env.VITE_WATCHDOG_URL ?? ''
