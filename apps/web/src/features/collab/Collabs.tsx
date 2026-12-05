import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconUsersGroup } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { Collab } from '../../api/types'
import { money } from '../../lib/format'
import { Bar, ErrorText } from '../../components/ui'
import { tr } from '../../lib/i18n'

function CollabCard({ c, groupId, budgetMax }: { c: Collab; groupId: string; budgetMax: number }) {
  const qc = useQueryClient()
  const [amount, setAmount] = useState(c.my_pledge ? String(c.my_pledge) : '')
  const [error, setError] = useState<unknown>(null)
  const save = async (remove = false) => {
    setError(null)
    try {
      await api(`/groups/${groupId}/collabs/${c.id}/pledge`, remove ? { method: 'DELETE' } : { method: 'PUT', body: { amount: Number(amount) } })
      if (remove) setAmount('')
      qc.invalidateQueries({ queryKey: ['collabs', groupId] })
    } catch (e) {
      setError(e)
    }
  }
  return (
    <div className="card stack">
      <div className="row between">
        <strong>{c.title}</strong>
        <span className="badge">{c.mine ? tr('Ваша складчина') : tr('для {name}', { name: c.recipient_name })}</span>
      </div>
      {c.note && <div className="small muted">{c.note}</div>}
      <Bar value={Math.min(c.collected, c.target)} total={c.target} />
      <div className="small">
        {tr('Собрано {a} из {b}', { a: money(c.collected, c.currency), b: money(c.target, c.currency) })}
        <span className="muted"> {tr('(бюджет Санты плюс взносы)')}</span>
      </div>
      {c.contributors.length > 0 && (
        <div className="small muted">{tr('Скинулись:')} {c.contributors.map((p) => `${p.name} ${money(p.amount, c.currency)}`).join(', ')}</div>
      )}
      {!c.mine && (
        <div className="row">
          <input
            className="input"
            type="number"
            min={1}
            max={budgetMax}
            inputMode="numeric"
            placeholder={tr('До {sum}', { sum: money(budgetMax, c.currency) })}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <button className="btn pine" disabled={!amount} onClick={() => save()}>{c.my_pledge ? tr('Изменить') : tr('Скинуться')}</button>
          {c.my_pledge != null && <button className="btn ghost" onClick={() => save(true)}>{tr('Отозвать')}</button>}
        </div>
      )}
      <ErrorText error={error} />
    </div>
  )
}

/** Spec 024 (N10): pools by other Santas. The server hides pools for my own gift. */
export function GroupCollabs({ groupId, budgetMax }: { groupId: string; budgetMax: number }) {
  const q = useQuery({ queryKey: ['collabs', groupId], queryFn: () => api<Collab[]>(`/groups/${groupId}/collabs`) })
  const others = (q.data ?? []).filter((c) => !c.mine)
  if (others.length === 0) return null
  return (
    <>
      <div className="section-title">{tr('Складчины')}</div>
      {others.map((c) => <CollabCard key={c.id} c={c} groupId={groupId} budgetMax={budgetMax} />)}
    </>
  )
}

/** For the Santa on the recipient screen: open a pool or see its state. */
export function MyCollab({ groupId, budgetMax, currency }: { groupId: string; budgetMax: number; currency: string }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['collabs', groupId], queryFn: () => api<Collab[]>(`/groups/${groupId}/collabs`) })
  const mine = q.data?.find((c) => c.mine)
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [target, setTarget] = useState(String(budgetMax * 2))
  const [note, setNote] = useState('')
  const [error, setError] = useState<unknown>(null)

  if (mine) return <CollabCard c={mine} groupId={groupId} budgetMax={budgetMax} />
  if (!open)
    return (
      <button className="btn ghost block" onClick={() => setOpen(true)}>
        <IconUsersGroup size={18} /> {tr('Предложить складчину')}
      </button>
    )
  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      await api(`/groups/${groupId}/collabs`, { body: { title, target: Number(target), note: note || null } })
      qc.invalidateQueries({ queryKey: ['collabs', groupId] })
      qc.invalidateQueries({ queryKey: ['recipient', groupId] })
    } catch (err) {
      setError(err)
    }
  }
  return (
    <form className="card stack" onSubmit={create}>
      <h3 style={{ margin: 0 }}>{tr('Складчина')}</h3>
      <p className="small muted" style={{ margin: 0 }}>
        {tr('Другие участники увидят сбор, но не узнают, что Санта вы. Подопечный о сборе не узнает.')}
      </p>
      <input className="input" required maxLength={200} placeholder={tr('Что хотите подарить')} value={title} onChange={(e) => setTitle(e.target.value)} />
      <input
        className="input"
        type="number"
        min={1}
        max={budgetMax * 3}
        required
        placeholder={tr('Цель, до {sum}', { sum: money(budgetMax * 3, currency) })}
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      />
      <input className="input" maxLength={500} placeholder={tr('Комментарий (необязательно)')} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="row">
        <button className="btn pine grow">{tr('Открыть сбор')}</button>
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>{tr('Отмена')}</button>
      </div>
      <ErrorText error={error} />
    </form>
  )
}
