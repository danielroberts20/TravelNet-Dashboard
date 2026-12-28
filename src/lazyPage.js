import { lazy } from 'react'
import { reloadOnce } from './chunkReload'

// A page loaded only when it is first opened. If its file cannot be fetched, reload once; while the browser is
// reloading the promise never settles, so the loading line stays up instead of an error.
export const lazyPage = (load) => lazy(() => load().catch((err) => {
  if (reloadOnce()) return new Promise(() => {})
  throw err
}))
