import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconBulb, IconCamera, IconExternalLink, IconMessageCircle } from '@tabler/icons-react'
import { api } from '../../lib/api'
import type { Idea, Recipient } from '../../lib/api'
import { budget, money } from '../../lib/format'
import { haptic } from '../../lib/telegram'
import { Avatar, ErrorText, Spinner, TopBar } from '../../components/ui'
import { ProfileCard } from '../../components/ProfileCard'
import { Checklist } from '../../components/Checklist'
import { MyCollab } from '../../components/Collabs'
import { SantaDelivery } from '../../components/Delivery'
import { Handover } from '../../components/Handover'
import { useGroup } from './GroupLayout'

export default function RecipientPage() {
  const { group: g } = useGroup()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['recipient', g.id], queryFn: () => api<Recipient>(`/groups/${g.id}/my-recipient`) })
  const [ideas, setIdeas] = useState<Idea[] | null>(null)
  const [ideasBusy, setIdeasBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const loadIdeas = async () => {
    setIdeasBusy(true)
    setError(null)
    try {
      const r = await api<{ ideas: Idea[] }>(`/groups/${g.id}/ideas`, { method: 'POST' })
      setIdeas(r.ideas)
    } catch (e) {
      setError(e)
    } finally {
      setIdeasBusy(false)
    }
  }

  const toggle = async (what: 'bought' | 'wrapped', on: boolean) => {
    try {
      await api(`/groups/${g.id}/status/${what}`, { method: on ? 'DELETE' : 'POST' })
      haptic('success')
      qc.invalidateQueries({ queryKey: ['recipient', g.id] })
      qc.invalidateQueries({ queryKey: ['checklist', g.id] })
    } catch (e) {
      setError(e)
    }
  }

  if (q.isLoading) return <Spinner />
  if (q.error || !q.data)
    return (
      <>
        <TopBar title="Подопечный" back={`/g/${g.id}`} />
        <ErrorText error={q.error} />
      </>
    )
  const r = q.data
  const wl = r.wishlist

  return (
    <>
      <TopBar title="Вы дарите" back={`/g/${g.id}`} />
      <div className="hero row" style={{ gap: 14 }}>
        <Avatar name={r.name} url={r.avatar_url} size={56} />
        <div className="grow">
          <h2 style={{ margin: 0 }}>{r.name}</h2>
          <div className="small">Бюджет: <strong>{budget(r.budget_min, r.pooled_budget_max, r.currency)}</strong></div>
          {r.pooled_budget_max > r.budget_max && <div className="small muted">с учетом складчины</div>}
        </div>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <Link className="btn pine grow" to={`/g/${g.id}/chat/recipient`}>
          <IconMessageCircle size={18} /> Написать анонимно
        </Link>
        <Link className="btn outline grow" to={`/g/${g.id}/score`}>
          <IconCamera size={18} /> Оценить подарок
        </Link>
      </div>
      <div className="row">
        <button className={`btn grow ${r.bought ? 'ghost' : 'primary'}`} onClick={() => toggle('bought', r.bought)}>
          {r.bought ? 'Куплен. Отменить' : 'Я купил подарок'}
        </button>
        <button className={`btn grow ${r.wrapped ? 'ghost' : 'pine'}`} disabled={!r.bought} onClick={() => toggle('wrapped', r.wrapped)}>
          {r.wrapped ? 'Упакован. Отменить' : 'Упаковал'}
        </button>
      </div>

      <div style={{ marginTop: 12 }}>
        <Checklist groupId={g.id} />
      </div>

      <div className="section-title">Вишлист</div>
      {wl.items.length === 0 ? (
        <div className="card muted">Вишлист пуст. Спросите в анонимном чате или посмотрите подсказки ниже.</div>
      ) : (
        <div className="card list">
          {wl.items.map((it) => (
            <div className="list-item" key={it.id}>
              {it.image_url && <img className="thumb" src={it.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}>
                  <strong>{it.title}</strong>
                  {it.url && (
                    <a href={it.url} target="_blank" rel="noreferrer" aria-label="Открыть ссылку">
                      <IconExternalLink size={16} />
                    </a>
                  )}
                </div>
                <div className="row small muted wrap" style={{ gap: 6 }}>
                  {it.price != null && <span>{money(it.price, r.currency)}</span>}
                  {it.over_budget && <span className="badge red">Выше бюджета</span>}
                  {it.comment && <span>{it.comment}</span>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {(wl.do_not_give || wl.sizes) && (
        <div className="card stack small">
          {wl.do_not_give && <div><strong>Не дарить:</strong> {wl.do_not_give}</div>}
          {wl.sizes && <div><strong>Размеры:</strong> {wl.sizes}</div>}
        </div>
      )}

      {r.gift_profile ? (
        <ProfileCard card={r.gift_profile} title="Подсказка из анкеты" />
      ) : (
        <div className="card muted small">Подопечный не прошел анкету или скрыл профиль.</div>
      )}

      <div className="section-title">Идеи в рамках бюджета</div>
      {!ideas && (
        <button className="btn ghost block" disabled={ideasBusy} onClick={loadIdeas}>
          <IconBulb size={18} /> {ideasBusy ? 'Подбираем...' : 'Подобрать идеи'}
        </button>
      )}
      {ideas?.map((i) => (
        <div className="card" key={i.title}>
          <div className="row between">
            <strong>{i.title}</strong>
            <span className="badge">{money(i.price, r.currency)}</span>
          </div>
          <p className="small muted" style={{ margin: '6px 0 0' }}>{i.why}</p>
        </div>
      ))}

      <div className="section-title">Как вручить</div>
      <MyCollab groupId={g.id} budgetMax={r.budget_max} currency={r.currency} />
      <div style={{ height: 12 }} />
      <SantaDelivery groupId={g.id} />
      <Handover groupId={g.id} />
      <ErrorText error={error} />
    </>
  )
}
