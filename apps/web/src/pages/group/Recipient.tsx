import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconBulb, IconCamera, IconExternalLink, IconMessageCircle } from '@tabler/icons-react'
import { api, ApiError } from '../../api/client'
import type { Idea, Recipient } from '../../api/types'
import { budget, money } from '../../lib/format'
import { haptic } from '../../lib/telegram'
import { Avatar, ErrorText, Spinner, TopBar } from '../../components/ui'
import { ProfileCard } from '../../features/profile/ProfileCard'
import { Checklist } from '../../features/santa/Checklist'
import { MyCollab } from '../../features/collab/Collabs'
import { SantaDelivery } from '../../features/delivery/Delivery'
import { Handover } from '../../features/santa/Handover'
import { HelpRatingCard } from '../../features/rating/Rating'
import { useGroup } from './GroupLayout'
import { tr } from '../../lib/i18n'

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

  const giveUp = async (undo: boolean) => {
    if (!undo && !confirm(tr('Не успеваете подарить? Вашего получателя передадут запасному Санте, и он все равно получит подарок. Никто не узнает, что это были вы.')))
      return
    setError(null)
    try {
      await api(`/groups/${g.id}/status/give-up`, { method: undo ? 'DELETE' : 'POST' })
      haptic(undo ? 'success' : 'warning')
      qc.invalidateQueries({ queryKey: ['recipient', g.id] })
    } catch (e) {
      setError(e)
    }
  }

  if (q.isLoading) return <Spinner />
  if (q.error || !q.data) {
    const code = q.error instanceof ApiError ? (q.error.data as { detail?: { code?: string } })?.detail?.code : undefined
    const text: Record<string, string> = {
      rescued: tr('Ваш получатель передан запасному Санте. Он обязательно получит подарок, спасибо, что сказали честно.'),
      left: tr('Ваш получатель вышел из игры. Вы в списке запасных Сант: если кому-то понадобится помощь, мы напишем.'),
      no_pair: tr('Сейчас у вас нет получателя. Вы в списке запасных Сант: если кому-то понадобится помощь, мы напишем.'),
    }
    return (
      <>
        <TopBar title={tr('Подопечный')} back={`/g/${g.id}`} />
        {code && text[code] ? <div className="card">{text[code]}</div> : <ErrorText error={q.error} />}
      </>
    )
  }
  const r = q.data
  const wl = r.wishlist

  return (
    <>
      <TopBar title={tr('Вы дарите')} back={`/g/${g.id}`} />
      <div className="hero row" style={{ gap: 14 }}>
        <Avatar name={r.name} url={r.avatar_url} size={56} />
        <div className="grow">
          <h2 style={{ margin: 0 }}>{r.name}</h2>
          <div className="small">{tr('Бюджет:')} <strong>{budget(r.budget_min, r.pooled_budget_max, r.currency)}</strong></div>
          {r.pooled_budget_max > r.budget_max && <div className="small muted">{tr('с учетом складчины')}</div>}
        </div>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <Link className="btn pine grow" to={`/g/${g.id}/chat/recipient`}>
          <IconMessageCircle size={18} /> {tr('Написать анонимно')}
        </Link>
        <Link className="btn outline grow" to={`/g/${g.id}/score`}>
          <IconCamera size={18} /> {tr('Оценить подарок')}
        </Link>
      </div>
      <div className="row">
        <button className={`btn grow ${r.bought ? 'ghost' : 'primary'}`} onClick={() => toggle('bought', r.bought)}>
          {r.bought ? tr('Куплен. Отменить') : tr('Я купил подарок')}
        </button>
        <button className={`btn grow ${r.wrapped ? 'ghost' : 'pine'}`} disabled={!r.bought} onClick={() => toggle('wrapped', r.wrapped)}>
          {r.wrapped ? tr('Упакован. Отменить') : tr('Упаковал')}
        </button>
      </div>

      {r.abandoned && (
        <div className="note" style={{ marginTop: 12 }}>
          {tr('Вы сказали, что не успеваете. Организатор передаст вашего получателя запасному Санте.')}{' '}
          <button className="btn ghost sm" onClick={() => giveUp(true)}>{tr('Я все-таки успею')}</button>
        </div>
      )}

      <div style={{ marginTop: 12 }}>
        <Checklist groupId={g.id} />
      </div>
      <HelpRatingCard groupId={g.id} />

      <div className="section-title">{tr('Вишлист')}</div>
      {wl.items.length === 0 ? (
        <div className="card muted">{tr('Вишлист пуст. Спросите в анонимном чате или посмотрите подсказки ниже.')}</div>
      ) : (
        <div className="card list">
          {wl.items.map((it) => (
            <div className="list-item" key={it.id}>
              {it.image_url && <img className="thumb" src={it.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}>
                  <strong>{it.title}</strong>
                  {it.url && (
                    <a href={it.url} target="_blank" rel="noreferrer" aria-label={tr('Открыть ссылку')}>
                      <IconExternalLink size={16} />
                    </a>
                  )}
                </div>
                <div className="row small muted wrap" style={{ gap: 6 }}>
                  {it.price != null && <span>{money(it.price, r.currency)}</span>}
                  {it.over_budget && <span className="badge red">{tr('Выше бюджета')}</span>}
                  {it.comment && <span>{it.comment}</span>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {(wl.do_not_give || wl.sizes) && (
        <div className="card stack small">
          {wl.do_not_give && <div><strong>{tr('Не дарить:')}</strong> {wl.do_not_give}</div>}
          {wl.sizes && <div><strong>{tr('Размеры:')}</strong> {wl.sizes}</div>}
        </div>
      )}

      {r.gift_profile ? (
        <ProfileCard card={r.gift_profile} title={tr('Подсказка из анкеты')} />
      ) : (
        <div className="card muted small">{tr('Подопечный не прошел анкету или скрыл профиль.')}</div>
      )}

      <div className="section-title">{tr('Идеи в рамках бюджета')}</div>
      {!ideas && (
        <button className="btn ghost block" disabled={ideasBusy} onClick={loadIdeas}>
          <IconBulb size={18} /> {ideasBusy ? tr('Подбираем...') : tr('Подобрать идеи')}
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

      <div className="section-title">{tr('Как вручить')}</div>
      <MyCollab groupId={g.id} budgetMax={r.budget_max} currency={r.currency} />
      <div style={{ height: 12 }} />
      <SantaDelivery groupId={g.id} />
      <Handover groupId={g.id} />
      {!r.abandoned && !r.bought && (
        <button className="btn ghost block" style={{ marginTop: 16 }} onClick={() => giveUp(false)}>
          {tr('Не успеваю подарить')}
        </button>
      )}
      <ErrorText error={error} />
    </>
  )
}
