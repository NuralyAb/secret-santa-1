import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconCalendarEvent, IconConfetti, IconCopy, IconSettings, IconShare, IconWallet } from '@tabler/icons-react'
import { api } from '../../lib/api'
import type { GroupDetail, Progress } from '../../lib/api'
import { budget, dateTime, daysUntil } from '../../lib/format'
import { haptic, shareInvite } from '../../lib/telegram'
import { STATUS_TEXT } from '../../lib/texts'
import { Avatar, Bar, ErrorText, TopBar } from '../../components/ui'
import { useGroup } from './GroupLayout'
import { Insights } from '../../components/Insights'
import { GroupCollabs } from '../../components/Collabs'
import { MyDelivery } from '../../components/Delivery'

export default function Overview() {
  const { group: g, refetch } = useGroup()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const drawn = g.status !== 'open'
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
            <Link className="icon-btn" to="settings" aria-label="Настройки группы">
              <IconSettings />
            </Link>
          ) : undefined
        }
      />

      <div className="hero">
        <span className="badge gold">{STATUS_TEXT[g.status]}</span>
        <h2 style={{ marginTop: 10 }}>
          {drawn ? `До вручения ${daysUntil(g.gift_at)} дн.` : `До жеребьевки ${daysUntil(g.draw_at)} дн.`}
        </h2>
        <div className="stack small" style={{ gap: 6 }}>
          <div className="row"><IconWallet size={18} /> Бюджет: <strong>{budget(g.budget_min, g.budget_max, g.currency)}</strong></div>
          <div className="row"><IconCalendarEvent size={18} /> Жеребьевка: {dateTime(g.draw_at)}</div>
          <div className="row"><IconConfetti size={18} /> Вручение: {dateTime(g.gift_at)}</div>
        </div>
      </div>

      {g.draw_error && g.is_organizer && !drawn && <div className="note bad">{g.draw_error}</div>}
      {g.repeat_relaxed && (
        <div className="note">С прошлогодними запретами жеребьевка была невозможна, поэтому некоторые пары могли повториться.</div>
      )}
      {g.is_organizer && <Insights groupId={g.id} />}

      {drawn && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Ваш статус</h3>
          <Link className="btn primary block" to="recipient">Кому я дарю</Link>
          {g.my_status.received ? (
            <button className="btn ghost block" disabled={busy} onClick={() => act(() => api(`/groups/${g.id}/status/received`, { method: 'DELETE' }))}>
              Отменить "подарок получен"
            </button>
          ) : (
            <button className="btn pine block" disabled={busy} onClick={() => act(() => api(`/groups/${g.id}/status/received`, { method: 'POST' }))}>
              Я получил подарок
            </button>
          )}
          <Link className="btn ghost block" to="chat/santa">Написать своему Санте</Link>
        </div>
      )}

      {drawn && g.is_organizer && progress.data && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Прогресс группы</h3>
          <div className="small muted">Купили подарок: {progress.data.bought} из {progress.data.total}</div>
          <Bar value={progress.data.bought} total={progress.data.total} />
          <div className="small muted">Получили: {progress.data.received} из {progress.data.total}</div>
          <Bar value={progress.data.received} total={progress.data.total} tone="red" />
        </div>
      )}

      {g.status === 'drawn' && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Раскрытие Сант</h3>
          {g.reveal_vote_open ? (
            <Link className="btn primary block" to="reveal">Проголосовать за раскрытие</Link>
          ) : new Date(g.gift_at) > new Date() ? (
            <p className="small muted" style={{ margin: 0 }}>Голосование откроется в день вручения, {dateTime(g.gift_at)}.</p>
          ) : g.is_organizer ? (
            <button className="btn ghost block" disabled={busy} onClick={() => act(() => api(`/groups/${g.id}/reveal/vote-start`, { method: 'POST' }))}>
              Начать голосование
            </button>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>Организатор может предложить раскрыть, кто кому дарил.</p>
          )}
        </div>
      )}
      {g.status === 'revealed' && (
        <Link className="btn primary block" to="reveal" style={{ marginBottom: 12 }}>Посмотреть, кто кому дарил</Link>
      )}

      {drawn && <GroupCollabs groupId={g.id} budgetMax={g.budget_max} />}
      {drawn && <MyDelivery groupId={g.id} />}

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
          Повторить в следующем году
        </button>
      )}

      {!drawn && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Пригласить участников</h3>
          <div className="row">
            <button className="btn pine grow" onClick={() => shareInvite(inviteUrl, `Присоединяйся к Тайному Санте "${g.title}"`)}>
              <IconShare size={18} /> Поделиться
            </button>
            <button className="btn ghost" onClick={copy} aria-label="Скопировать ссылку">
              <IconCopy size={18} /> {copied ? 'Готово' : 'Ссылка'}
            </button>
          </div>
          {g.is_organizer && (
            <>
              <button
                className="btn primary block"
                disabled={busy || g.members_count < 3}
                onClick={() => {
                  if (confirm('Провести жеребьевку сейчас? После нее состав группы менять нельзя.'))
                    act(() => api(`/groups/${g.id}/draw`, { method: 'POST' }))
                }}
              >
                Провести жеребьевку сейчас
              </button>
              {g.members_count < 3 && <p className="small muted" style={{ margin: 0 }}>Нужно минимум 3 участника.</p>}
            </>
          )}
        </div>
      )}
      <ErrorText error={error} />

      {!drawn && !g.is_organizer && (
        <button
          className="btn ghost block"
          disabled={busy}
          onClick={() => {
            if (confirm('Выйти из группы? Ваш вишлист в ней удалится.'))
              act(async () => {
                await api(`/groups/${g.id}/leave`, { method: 'POST' })
                navigate('/', { replace: true })
              })
          }}
        >
          Выйти из группы
        </button>
      )}

      <div className="section-title">Участники ({g.members_count})</div>
      <div className="card list">
        {g.members.map((m) => (
          <div className="list-item" key={m.user_id}>
            <Avatar name={m.name} url={m.avatar_url} />
            <span className="grow ellipsis">{m.name}</span>
            {m.role === 'organizer' && <span className="badge gold">Организатор</span>}
          </div>
        ))}
      </div>
    </>
  )
}
