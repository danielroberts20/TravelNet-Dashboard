import { useEffect, useMemo, useState } from 'react'
import { money } from '../../hubStatus'
import { Button, Check, Field, Sheet } from '../../ui'
import { send } from './FinanceScreen'

const SHOWN = 40
const titleCase = (text) => text.replace(/(^| )\w/g, (c) => c.toUpperCase())

/**
 * Pick the ways one merchant has been written and give them one name. Ticking a version also ticks the longer ones that
 * start with it ("shop" brings "shop hill street"), so what is ticked is what gets combined; untick any that are a
 * different place. New payments that start with a ticked version join on their own.
 *
 * `group` is null for a new one, or {id, name}. `onSaved(message)` runs after any change.
 */
export default function CombineSheet({ group, onClose, onSaved }) {
  const [found, setFound] = useState(null)
  const [ticked, setTicked] = useState(new Set())
  const [name, setName] = useState(group?.name || '')
  const [typed, setTyped] = useState(Boolean(group))
  const [q, setQ] = useState('')
  const [splitting, setSplitting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  useEffect(() => {
    let live = true
    send('/api/finance/merchant-versions', 'GET')
      .then((r) => {
        if (!live) return
        const mine = (v) => Boolean(group) && v.group_id === group.id
        setTicked(new Set(r.versions.filter(mine).map((v) => v.key)))
        setFound({ ...r, versions: [...r.versions].sort((a, b) => mine(b) - mine(a)) })
      })
      .catch((e) => { if (live) setErr(e.message) })
    return () => { live = false }
  }, [group])

  const groupNames = useMemo(() => Object.fromEntries((found?.groups || []).map((g) => [g.id, g.name])), [found])
  const matching = (found?.versions || []).filter((v) => `${v.label} ${v.key}`.toLowerCase().includes(q.trim().toLowerCase()))

  const toggle = (key, on) => {
    const next = new Set(ticked)
    if (on) {
      next.add(key)
      found.versions.filter((v) => v.group_id == null && v.key.startsWith(`${key} `)).forEach((v) => next.add(v.key))
    } else next.delete(key)
    setTicked(next)
    if (!typed) setName(next.size ? titleCase([...next].sort((a, b) => a.length - b.length)[0]) : '')
  }

  const run = async (path, method, body, message) => {
    setBusy(true)
    setErr(null)
    try {
      onSaved(message(await send(path, method, body)))
    } catch (e) {
      setErr(e.message)
      setBusy(false)
    }
  }

  const save = () => run(group ? `/api/finance/merchant-groups/${group.id}` : '/api/finance/merchant-groups',
    group ? 'PUT' : 'POST', { name: name.trim(), keys: [...ticked] },
    (r) => `${r.name}: ${r.transactions} transaction${r.transactions === 1 ? '' : 's'} counted together`)

  return (
    <Sheet title={group ? 'Combined merchant' : 'Combine merchants'} onClose={onClose}>
      <Field label="One name for them" value={name} maxLength={120} placeholder="e.g. Harbour Coffee"
        onChange={(e) => { setName(e.target.value); setTyped(true) }} />
      <Field label="Find versions" type="search" value={q} placeholder="Part of the merchant’s name"
        onChange={(e) => setQ(e.target.value)} />

      {!found && !err && <p className="tn-foot">Loading merchants…</p>}
      <div className="tn-rows tn-wrap">
        {matching.slice(0, SHOWN).map((v) => (
          <Check key={v.key} checked={ticked.has(v.key)} onChange={(on) => toggle(v.key, on)}
            label={<span>
              {v.label}
              <span className="tn-cell-note">
                {v.count} payment{v.count === 1 ? '' : 's'} · {money(v.spent_gbp, 'GBP')}
                {v.group_id != null && v.group_id !== group?.id && ` · now in ${groupNames[v.group_id]}`}
              </span>
            </span>} />
        ))}
      </div>
      {matching.length > SHOWN && <p className="tn-foot">{matching.length - SHOWN} more. Search to find them.</p>}
      {found && matching.length === 0 && <p className="tn-foot">No merchant matches.</p>}

      {err && <p className="tn-note tn-tone-red" role="alert">{err}</p>}
      <div className="tn-actions">
        <Button disabled={busy || !name.trim() || !ticked.size} onClick={save}>
          {group ? 'Save' : 'Combine'} {ticked.size} version{ticked.size === 1 ? '' : 's'}
        </Button>
        {group && !splitting && <Button kind="danger" onClick={() => setSplitting(true)}>Uncombine</Button>}
        {group && splitting && (
          <>
            <Button kind="danger" disabled={busy}
              onClick={() => run(`/api/finance/merchant-groups/${group.id}`, 'DELETE', null, () => 'Split again')}>
              Yes, split them
            </Button>
            <Button kind="plain" onClick={() => setSplitting(false)}>Keep together</Button>
          </>
        )}
      </div>
    </Sheet>
  )
}
