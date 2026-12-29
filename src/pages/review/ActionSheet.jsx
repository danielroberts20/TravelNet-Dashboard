import { useEffect, useState } from 'react'
import { fieldOptions, keyPick, postBody, ready, startValues } from '../../reviewInbox'
import { Button, Field, Sheet } from '../../ui'

const INPUT = { datetime: 'datetime-local', number: 'number', decimal: 'number' }

export function Fields({ fields, values, set, numbered }) {
  return fields.map((f) => {
    if (f.type === 'choices') {
      const on = values[f.key] || []
      return (
        <fieldset key={f.key} className="tn-fieldset">
          <legend className="tn-foot">{f.label}</legend>
          {f.options.map((o) => (
            <label key={o.value} className="tn-check">
              <input type="checkbox" checked={on.includes(o.value)}
                     onChange={() => set(f.key, on.includes(o.value) ? on.filter((v) => v !== o.value) : [...on, o.value])} />
              {o.label}
            </label>
          ))}
        </fieldset>
      )
    }
    if (f.type === 'choice') {
      const options = fieldOptions(f, values)
      return (
        <Field key={f.key} label={f.label} as="select" value={values[f.key] ?? ''} disabled={f.options_by && !options.length}
               onChange={(e) => set(f.key, e.target.value)}>
          {!options.some((o) => o.value === values[f.key]) && <option value="">Choose…</option>}
          {options.map((o, i) => <option key={o.value} value={o.value}>{numbered ? `${numbered(o.value, i)} · ` : ''}{o.label}</option>)}
        </Field>
      )
    }
    return (
      <Field key={f.key} label={f.label} as={f.type === 'longtext' ? 'textarea' : 'input'} value={values[f.key] ?? ''}
             {...(f.type === 'longtext' ? { rows: 3 } : { type: INPUT[f.type] || 'text' })}
             {...(f.type === 'decimal' ? { step: '0.01' } : {})}
             maxLength={f.max_length ?? undefined} min={f.min ?? undefined} max={f.max ?? undefined}
             placeholder={f.placeholder ?? undefined} onChange={(e) => set(f.key, e.target.value)} />
    )
  })
}

/**
 * The form or confirmation an action asks for before it runs. In a dismiss or snooze sheet a number (or u) picks the
 * reason or time and sends it, when `keys` is set (it was opened from the keyboard).
 */
export default function ActionSheet({ card, action, busy, keys, onClose, onSend }) {
  const [values, setValues] = useState(() => startValues(action.fields))
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value, ...(key === 'category' ? { sub_category: '' } : {}) }))
  const numbered = keys && ['dismiss', 'snooze'].includes(action.id)
  useEffect(() => {
    if (!numbered) return undefined
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return
      const value = keyPick(action, e.key)
      if (value === null) return
      e.preventDefault()
      onSend(card, action, postBody(action, { ...values, [action.fields[0].key]: value }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [numbered, action, card, values, onSend])

  const number = (value, i) => (action.id === 'snooze' ? { '1d': '1', '7d': '7', next_upload: 'u' }[value] : i + 1)
  const ok = ready(action.fields, values)
  return (
    <Sheet title={action.label} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (ok && !busy) onSend(card, action, postBody(action, values)) }}>
        {action.consequence && <p className="tn-ask-text">{action.consequence}</p>}
        <Fields fields={action.fields} values={values} set={set} numbered={numbered ? number : null} />
        <div className="tn-actions">
          <button type="submit" className="tn-btn tn-btn-filled tn-wide" disabled={busy || !ok}>
            {action.confirm ? action.label : 'Save'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
