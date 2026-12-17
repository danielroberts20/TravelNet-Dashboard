import { useState } from 'react'
import { Card } from '../Card'

const WATCHDOG_CHECK_ORDER = ['internet', 'tailscale', 'api', 'shelly', 'cloudflare', 'prefect', 'ssh_tailscale', 'ssh_lan']

function formatWatchdogTime(ts) {
  if (!ts) return null
  const parts = ts.split(' ')
  if (parts.length < 2) return ts
  return parts[1].split(',')[0]
}

/** The Watchdog card: healthy count, last check time, and the individual checks when opened. */
export default function WatchdogCard({ watchdog }) {
  const [wdExpanded, setWdExpanded] = useState(false)
        const checks  = watchdog?.checks || {}
        const hasData = Object.keys(checks).length > 0
        const timeStr = formatWatchdogTime(watchdog?.timestamp)
        const ordered = [
          ...WATCHDOG_CHECK_ORDER.filter(k => k in checks),
          ...Object.keys(checks).filter(k => !WATCHDOG_CHECK_ORDER.includes(k)),
        ]
        const healthy = ordered.filter(k => checks[k].ok === true).length
        const failed  = ordered.filter(k => checks[k].ok === false).length
        const total   = healthy + failed
        const summaryColor = total === 0 ? 'var(--text-dim)' : failed > 0 ? 'var(--red)' : 'var(--green)'
        return (
          <>
            <style>{`
              @keyframes wd-pulse {
                0%, 100% { opacity: 1; box-shadow: 0 0 0 0 currentColor; }
                50%       { opacity: .7; box-shadow: 0 0 0 5px transparent; }
              }
              .wd-dot { animation: wd-pulse 4.8s ease-in-out infinite; }
            `}</style>
                        <Card style={{ marginBottom: 0 }}>
              {!hasData ? (
                <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--text-dim)' }}>
                  Unavailable
                </span>
              ) : (
                <>
                <div
                  onClick={() => setWdExpanded(v => !v)}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', userSelect: 'none' }}
                >
                  <div style={{ width: '9px', height: '9px', borderRadius: '50%', background: summaryColor, flexShrink: 0 }} />
                  <span style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: summaryColor }}>
                    {total === 0 ? 'No data yet' : `${healthy}/${total} healthy`}
                  </span>
                  {timeStr && (
                    <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-dim)', marginLeft: 'auto' }}>
                      Last check: {timeStr}
                    </span>
                  )}
                  <span style={{
                    fontSize: '10px', color: 'var(--text-dim)', marginLeft: timeStr ? '0' : 'auto',
                    transform: wdExpanded ? 'rotate(90deg)' : 'none', transition: 'transform .15s',
                  }}>
                    &#9656;
                  </span>
                </div>
                {wdExpanded && (
                  <div style={{
                    display: 'flex', flexDirection: 'column', marginTop: '16px',
                    border: '1px solid var(--border)', borderRadius: 'var(--radius)', overflow: 'hidden',
                  }}>
                    {ordered.map((key, i) => {
                      const check = checks[key]
                      const color = check.ok === true ? 'var(--green)' : check.ok === false ? 'var(--red)' : 'var(--text-dim)'
                      return (
                        <div
                          key={key}
                          title={check.detail || ''}
                          style={{
                            display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px',
                            borderTop: i === 0 ? 'none' : '1px solid var(--border)', cursor: 'default',
                          }}
                        >
                          <div className="wd-dot" style={{
                            width: '9px', height: '9px', borderRadius: '50%',
                            background: color, color, flexShrink: 0,
                          }} />
                          <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-hi)', textTransform: 'uppercase', letterSpacing: '.03em', flex: 1 }}>
                            {key}
                          </span>
                          {check.detail && (
                            <span style={{
                              fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-dim)',
                              maxWidth: '50%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            }}>
                              {check.detail}
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
                </>
              )}
            </Card>
          </>
        )
}
