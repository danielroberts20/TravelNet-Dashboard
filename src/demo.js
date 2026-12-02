// Demo build switches (see .env.demo). In the real Dashboard build none of these are set, so DEMO is false and
// nothing in the app behaves differently.
export const DEMO = import.meta.env.VITE_DEMO === '1'
export const TURNSTILE_SITEKEY = import.meta.env.VITE_TURNSTILE_SITEKEY ?? ''
export const DOCS_LINK = import.meta.env.VITE_DOCS_URL ?? ''
// The sidebar Watchdog link: the demo build points it at its own static demo page.
// The real addresses below are the defaults of the real build only. The test `demoBundle` checks that they are not
// left in the demo bundle: DEMO is a build-time constant, so the unused branch is removed from the demo output.
export const WATCHDOG_URL = DEMO
  ? (import.meta.env.VITE_WATCHDOG_URL ?? '')
  : (import.meta.env.VITE_WATCHDOG_URL ?? 'http://watchdog.tail186ff8.ts.net:9001')
export const PREFECT_UI_URL = DEMO
  ? ''   // no Prefect UI exists in the demo; the Schedule page hides its link
  : 'http://travelnet.tail186ff8.ts.net:4200/deployments'
