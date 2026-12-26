import { useEffect, useState } from 'react'
import { apiJson } from '../../api'
import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { Modal } from '../../components/Modal'
import NoteEditor from './NoteEditor'
import { money } from '../../hubStatus'
import { Time } from '../../components/Time'

/** What each note's status means, in plain words, and the badge colour to show it in. */
export function noteStatus(n) {
  if (n.status === 'matched') {
    return n.matched_table === 'transactions_staging'
      ? ['matched', 'green', 'Paired with a bank-feed row that is not in the list yet']
      : ['matched', 'green', 'Paired with the transaction below']
  }
  if (n.status === 'ambiguous') return ['needs review', 'yellow', 'More than one transaction fits; settle it in the review queue']
  if (n.status === 'expired') return ['no match', 'red', 'No transaction appeared once the bank feed had moved past this note']
  return ['waiting', 'blue', 'Waiting for the bank feed or statement to bring this transaction in']
}

/** The latest spend notes (the Shortcut's "what did you buy" answers), including the ones with no transaction yet. */
export default function SpendNotesCard({ refreshKey, showToast, onChange }) {
  const [notes, setNotes] = useState(null)
  const [editing, setEditing] = useState(null)

  useEffect(() => {
    let live = true
    apiJson('/api/finance/spend-notes?limit=10')
      .then((d) => { if (live) setNotes(d.error ? [] : d.items || []) })
      .catch(() => { if (live) setNotes([]) })
    return () => { live = false }
  }, [refreshKey])

  if (!notes || !notes.length) return null
  return (
    <Card title="Spend notes">
      <div className="table-wrap">
        <table>
          <thead><tr><th>What</th><th>Bank</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            {notes.map((n) => {
              const [label, variant, why] = noteStatus(n)
              return (
                <tr key={n.id}>
                  <td style={{ maxWidth: 320, minWidth: 150, wordBreak: 'break-word' }}>
                    <div style={{ color: 'var(--text-hi)' }}>{n.description}</div>
                    <div className="dim" style={{ fontSize: 11 }}>{n.merchant && <>{n.merchant} · </>}<Time value={n.noted_at} /></div>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 4 }} onClick={() => setEditing(n)}>Edit</button>
                  </td>
                  <td>{n.bank}</td>
                  <td className="mono" style={{ whiteSpace: 'nowrap' }}>{n.amount != null ? money(-n.amount, n.currency) : <span className="dim">?</span>}</td>
                  <td><span title={why}><Badge variant={variant}>{label}</Badge></span></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {editing && (
        <Modal open onClose={() => setEditing(null)} title="Edit note">
          <NoteEditor noteId={editing.id} text={editing.description} showToast={showToast}
                      onSaved={() => { setEditing(null); onChange() }} />
          {editing.status !== 'matched' && (
            <div className="dim" style={{ fontSize: 12 }}>
              To pair it yourself, open the transaction below and pick this note in its Note box.
            </div>
          )}
        </Modal>
      )}
    </Card>
  )
}
