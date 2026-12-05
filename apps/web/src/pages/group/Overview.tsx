import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconCalendarEvent, IconConfetti, IconCopy, IconDeviceTv, IconSettings, IconShare, IconWallet } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { GroupDetail, Progress } from '../../api/types'
import { budget, dateTime, daysUntil } from '../../lib/format'
import { haptic, shareInvite } from '../../lib/telegram'
import { STATUS_TEXT } from '../../features/profile/texts'
import { Avatar, Bar, ErrorText, TopBar } from '../../components/ui'
import { useGroup } from './GroupLayout'
import { Insights } from '../../features/organizer/Insights'
import { GroupCollabs } from '../../features/collab/Collabs'
import { MyDelivery } from '../../features/delivery/Delivery'
import { tr } from '../../lib/i18n'
import { LeaveButton, MyRescues, PlayOptions, SitOutCard } from '../../features/care/Care'
import { GiftRatingCard } from '../../features/rating/Rating'
import { AnonymityLink } from '../../components/AnonymityLink'
import { GiftOpen } from '../../features/celebrate/GiftOpen'
import { GroupTree } from '../../features/tree/GroupTree'
import { useAuth } from '../../lib/auth'

export default function Overview() {
  const { group: g, refetch } = useGroup()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { me } = useAuth()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const drawn = g.status !== 'open'
  const playing = drawn && !g.my_sitting_out
  const progress = useQuery({
    queryKey: ['progress', g.id],
    queryFn: () => api<Progress>(`/groups/${g.id}/progress`),
    enabled: drawn && g.is_organizer,
  })

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      haptic('success')
      refetch()
      qc.invalidateQueries({ queryKey: ['groups'] })
      qc.invalidateQueries({ queryKey: ['progress', g.id] })
      qc.invalidateQueries({ queryKey: ['tree', g.id] })
      qc.invalidateQueries({ queryKey: ['rating', g.id] })
    } catch (e) {
      haptic('error')
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  const inviteUrl = g.invite.telegram ?? g.invite.web
  const copy = async () => {
    await navigator.clipboard?.writeText(inviteUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <>
      <TopBar
        title={g.title}
        back="/"
        right={
          g.is_organizer && !drawn ? (
            <Link className="icon-btn" to="settings" aria-label={tr('Настройки группы')}>
              <IconSettings />
            </Link>
          ) : undefined
        }
      />

      <div className="hero">
        <span className="badge gold">{tr(STATUS_TEXT[g.status])}</span>
        <h2 style={{ marginTop: 10 }}>
          {drawn ? tr('До вручения {n} дн.', { n: daysUntil(g.gift_at) }) : tr('До жеребьевки {n} дн.', { n: daysUntil(g.draw_at) })}
        </h2>
        <div className="stack small" style={{ gap: 6 }}>
          <div className="row"><IconWallet size={18} /> {tr('Бюджет:')} <strong>{budget(g.budget_min, g.budget_max, g.currency)}</strong></div>
          <div className="row"><IconCalendarEvent size={18} /> {tr('Жеребьевка:')} {dateTime(g.draw_at)}</div>
          <div className="row"><IconConfetti size={18} /> {tr('Вручение:')} {dateTime(g.gift_at)}</div>
        </div>
      </div>
      <GroupTree groupId={g.id} />
      <AnonymityLink />

      {g.draw_error && g.is_organizer && !drawn && <div className="note bad">{g.draw_error}</div>}
      {g.repeat_relaxed && (
        <div className="note">{tr('С прошлогодними запретами жеребьевка была невозможна, поэтому некоторые пары могли повториться.')}</div>
      )}
      {g.is_organizer && <Insights groupId={g.id} />}
      {g.my_sitting_out ? <SitOutCard g={g} /> : <PlayOptions g={g} />}
      {g.status === 'drawn' && !g.my_sitting_out && <MyRescues groupId={g.id} />}

      {playing && g.status === 'drawn' && me && <GiftOpen groupId={g.id} userId={me.id} />}
      {playing && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>{tr('Ваш статус')}</h3>
          <Link className="btn primary block" to="recipient">{tr('Кому я дарю')}</Link>
          {g.my_status.received ? (
            <button className="btn ghost block" disabled={busy} onClick={() => act(() => api(`/groups/${g.id}/status/received`, { method: 'DELETE' }))}>
              {tr('Отменить "подарок получен"')}
            </button>
          ) : (
            <button className="btn pine block" disabled={busy} onClick={() => act(() => api(`/groups/${g.id}/status/received`, { method: 'POST' }))}>
              {tr('Я получил подарок')}
            </button>
          )}
          <Link className="btn ghost block" to="chat/santa">{tr('Написать своему Санте')}</Link>
        </div>
      )}
      {playing && <GiftRatingCard groupId={g.id} />}

      {drawn && g.is_organizer && progress.data && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>{tr('Прогресс группы')}</h3>
          <div className="small muted">{tr('Купили подарок: {n} из {total}', { n: progress.data.bought, total: progress.data.total })}</div>
          <Bar value={progress.data.bought} total={progress.data.total} />
          <div className="small muted">{tr('Получили: {n} из {total}', { n: progress.data.received, total: progress.data.total })}</div>
          <Bar value={progress.data.received} total={progress.data.total} tone="red" />
        </div>
      )}

      {g.status === 'drawn' && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>{tr('Раскрытие Сант')}</h3>
          {g.reveal_vote_open ? (
            <Link className="btn primary block" to="reveal">{tr('Проголосовать за раскрытие')}</Link>
          ) : new Date(g.gift_at) > new Date() ? (
            <p className="small muted" style={{ margin: 0 }}>{tr('Голосование откроется в день вручения, {date}.', { date: dateTime(g.gift_at) })}</p>
          ) : g.is_organizer ? (
            <button className="btn ghost block" disabled={busy} onClick={() => act(() => api(`/groups/${g.id}/reveal/vote-start`, { method: 'POST' }))}>
              {tr('Начать голосование')}
            </button>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>{tr('Организатор может предложить раскрыть, кто кому дарил.')}</p>
          )}
        </div>
      )}
      {g.status === 'revealed' && (
        <Link className="btn primary block" to="reveal" style={{ marginBottom: 12 }}>{tr('Посмотреть, кто кому дарил')}</Link>
      )}

      {playing && <GroupCollabs groupId={g.id} budgetMax={g.budget_max} />}
      {playing && <MyDelivery groupId={g.id} />}

      {drawn && g.is_organizer && (
        <button
          className="btn ghost block"
          disabled={busy}
          style={{ marginBottom: 12 }}
          onClick={() =>
            act(async () => {
              const ng = await api<GroupDetail>(`/groups/${g.id}/repeat`, { body: {} })
              navigate(`/g/${ng.id}`)
            })
          }
        >
          {tr('Повторить в следующем году')}
        </button>
      )}

      {!drawn && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>{tr('Пригласить участников')}</h3>
          <div className="row">
            <button className="btn pine grow" onClick={() => shareInvite(inviteUrl, tr('Присоединяйся к Тайному Санте "{title}"', { title: g.title }))}>
              <IconShare size={18} /> {tr('Поделиться')}
            </button>
            <button className="btn ghost" onClick={copy} aria-label={tr('Скопировать ссылку')}>
              <IconCopy size={18} /> {copied ? tr('Готово') : tr('Ссылка')}
            </button>
          </div>
          {g.is_organizer && (
            <>
              <button
                className="btn primary block"
                disabled={busy || g.members_count < 3}
                onClick={() => {
                  if (confirm(tr('Провести жеребьевку сейчас? После нее состав группы менять нельзя.')))
                    act(() => api(`/groups/${g.id}/draw`, { method: 'POST' }))
                }}
              >
                {tr('Провести жеребьевку сейчас')}
              </button>
              {g.members_count < 3 && <p className="small muted" style={{ margin: 0 }}>{tr('Нужно минимум 3 участника.')}</p>}
            </>
          )}
        </div>
      )}
      {g.is_organizer && g.status !== 'revealed' && (
        <Link className="btn outline block" to={`/live/${g.id}`} style={{ marginBottom: 12 }}>
          <IconDeviceTv size={18} /> {tr('Режим мероприятия')}
        </Link>
      )}
      <ErrorText error={error} />

      <LeaveButton g={g} />

      <div className="section-title">{tr('Участники ({n})', { n: g.members_count })}</div>
      {g.is_organizer && !!g.sitting_out_count && (
        <p className="small muted" style={{ marginTop: -4 }}>{tr('Пропускают этот год: {n}', { n: g.sitting_out_count })}</p>
      )}
      <div className="card list">
        {g.members.map((m) => (
          <div className="list-item" key={m.user_id}>
            <Avatar name={m.name} url={m.avatar_url} />
            <span className="grow ellipsis">{m.name}</span>
            {m.role === 'organizer' && <span className="badge gold">{tr('Организатор')}</span>}
          </div>
        ))}
      </div>
    </>
  )
}
