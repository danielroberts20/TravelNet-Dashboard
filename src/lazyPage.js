import { lazy } from 'react'
import { reloadOnce } from './chunkReload'

// A page loaded only when it is first opened. If its file cannot be fetched, reload once; while the browser is
// reloading the promise never settles, so the loading line stays up instead of an error.
const loaders = []

export const lazyPage = (load) => {
  loaders.push(load)
  return lazy(() => load().catch((err) => {
    if (reloadOnce()) return new Promise(() => {})
    throw err
  }))
}

// Once the first page is up, fetch the others one at a time, so that opening them later does not wait on the
// network. The browser keeps the files, so this downloads them once per deploy. A failure here is left for the
// page itself to handle when it is opened.
export async function prefetchPages() {
  for (const load of loaders) {
    try {
      await load()
    } catch {
      return
    }
  }
}
