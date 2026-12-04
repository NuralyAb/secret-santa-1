import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconTruckDelivery } from '@tabler/icons-react'
import { api } from '../lib/api'
import type { Address, DeliveryState } from '../lib/api'
import { ErrorText, Field } from './ui'

const STATUS: Record<string, string> = { created: 'Заказ создан', courier: 'У курьера', delivered: 'Доставлено' }

function useDelivery(groupId: string) {
  return useQuery({
    queryKey: ['delivery', groupId],
    queryFn: () => api<DeliveryState>(`/groups/${groupId}/delivery`),
    refetchInterval: (q) => (q.state.data?.outgoing?.status === 'delivered' || q.state.data?.incoming?.status === 'delivered' ? false : 20_000),
  })
}

/** Spec 025 (N11), Santa side: send without seeing the address. */
export function SantaDelivery({ groupId }: { groupId: string }) {
  const qc = useQueryClient()
  const q = useDelivery(groupId)
  const [size, setSize] = useState('S')
  const [error, setError] = useState<unknown>(null)
  if (!q.data) return null
  const d = q.data
  const send = async () => {
    setError(null)
    try {
      await api(`/groups/${groupId}/delivery`, { body: { size } })
      qc.invalidateQueries({ queryKey: ['delivery', groupId] })
    } catch (e) {
      setError(e)
    }
  }
  return (
    <div className="card stack">
      <div className="row">
        <IconTruckDelivery className="accent" />
        <h3 style={{ margin: 0 }}>Отправить курьером</h3>
      </div>
      {d.outgoing ? (
        <div className="row between">
          <span>{STATUS[d.outgoing.status]}</span>
          <span className="badge">Трек {d.outgoing.tracking}</span>
        </div>
      ) : d.address_ready ? (
        <>
          <p className="small muted" style={{ margin: 0 }}>Адрес подопечного скрыт от вас, его увидит только служба доставки.</p>
          <div className="chips">
            {['S', 'M', 'L'].map((s) => (
              <button key={s} className={`chip${size === s ? ' on' : ''}`} onClick={() => setSize(s)}>Коробка {s}</button>
            ))}
          </div>
          <button className="btn pine block" onClick={send}>Вызвать курьера</button>
        </>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          Подопечный еще не указал адрес. Попросите его в анонимном чате, не называя себя.
        </p>
      )}
      <ErrorText error={error} />
    </div>
  )
}

/** Receiver side: my hidden address and the incoming gift. */
export function MyDelivery({ groupId }: { groupId: string }) {
  const qc = useQueryClient()
  const q = useDelivery(groupId)
  const addr = useQuery({ queryKey: ['address', groupId], queryFn: () => api<Address | null>(`/groups/${groupId}/delivery-address`) })
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<Address>({ city: '', address: '', phone: '', note: '' })
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    if (addr.data) setForm({ ...addr.data, note: addr.data.note ?? '' })
  }, [addr.data])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      await api(`/groups/${groupId}/delivery-address`, { method: 'PUT', body: { ...form, note: form.note || null } })
      setEditing(false)
      qc.invalidateQueries({ queryKey: ['address', groupId] })
      qc.invalidateQueries({ queryKey: ['delivery', groupId] })
    } catch (err) {
      setError(err)
    }
  }
  const remove = async () => {
    await api(`/groups/${groupId}/delivery-address`, { method: 'DELETE' })
    setForm({ city: '', address: '', phone: '', note: '' })
    qc.invalidateQueries({ queryKey: ['address', groupId] })
  }

  const inc = q.data?.incoming
  return (
    <div className="card stack">
      <div className="row">
        <IconTruckDelivery className="accent" />
        <h3 style={{ margin: 0 }}>Доставка подарка мне</h3>
      </div>
      {inc && (
        <div className="note ok row between">
          <span>Вам едет подарок: {STATUS[inc.status]}</span>
          <strong>{inc.tracking}</strong>
        </div>
      )}
      {!editing && addr.data && (
        <div className="row between">
          <span className="small">{addr.data.city}, {addr.data.address}</span>
          <div className="row" style={{ gap: 4 }}>
            <button className="btn ghost sm" onClick={() => setEditing(true)}>Изменить</button>
            <button className="btn ghost sm" onClick={remove}>Удалить</button>
          </div>
        </div>
      )}
      {!editing && !addr.data && (
        <>
          <p className="small muted" style={{ margin: 0 }}>
            Укажите адрес, если хотите получить подарок курьером. Санта его не увидит, адрес удалится через неделю после вручения.
          </p>
          <button className="btn ghost block" onClick={() => setEditing(true)}>Указать адрес</button>
        </>
      )}
      {editing && (
        <form className="stack" onSubmit={save}>
          <Field label="Город">
            <input className="input" required maxLength={80} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </Field>
          <Field label="Адрес">
            <input className="input" required minLength={3} maxLength={300} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label="Телефон для курьера">
            <input className="input" type="tel" required minLength={5} maxLength={30} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Комментарий">
            <input className="input" maxLength={300} value={form.note ?? ''} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
          <div className="row">
            <button className="btn pine grow">Сохранить</button>
            <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Отмена</button>
          </div>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  )
}
