import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '../../ui'

/**
 * One message bar at the foot of the screen. Each layer (page, sheet, photo viewer) shows its own, because a message
 * drawn under an open sheet cannot be seen. Returns [element, notify(text, warn)].
 */
export function useNotice() {
  const [notice, setNotice] = useState(null)
  const timer = useRef(null)
  const notify = useCallback((text, warn = false) => {
    clearTimeout(timer.current)
    setNotice({ text, warn })
    timer.current = setTimeout(() => setNotice(null), warn ? 12000 : 5000)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  const element = notice && (
    <div className={`tn-bar-fixed${notice.warn ? ' tn-bar-warn' : ''}`} role="status">
      <span>{notice.text}</span>
      <Button kind="plain" onClick={() => setNotice(null)}>Close</Button>
    </div>
  )
  return [element, notify]
}
