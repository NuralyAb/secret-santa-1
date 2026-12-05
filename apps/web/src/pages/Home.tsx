import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { IconChevronRight, IconGift, IconPlus, IconSparkles, IconUserCircle, IconUsers } from '@tabler/icons-react'
import { api } from '../api/client'
import type { GroupSummary } from '../api/types'
import { useAuth } from '../lib/auth'
import { budget, date, daysUntil } from '../lib/format'
import { STATUS_TEXT } from '../features/profile/texts'
import { ErrorText, Spinner, TopBar } from '../components/ui'
import { tr } from '../lib/i18n'
import Landing from '../features/landing/Landing'
import { ThemeToggle } from '../components/brand/ThemeSwitch'
import { Logo } from '../components/brand/Logo'
import { NewBadges } from '../features/achievements/Badges'

function nextStep(g: GroupSummary): string {
  if (g.status === 'revealed') return tr('Посмотрите, кто кому дарил')
  if (g.status === 'drawn') return tr('Узнайте, кому вы дарите')
  if (g.is_organizer && g.members_count < 3) return tr('Пригласите участников, нужно минимум 3')
  return tr('Жеребьевка {date}. Заполните вишлист', { date: date(g.draw_at) })
}

function Groups() {
  const { me } = useAuth()
  const q = useQuery({ queryKey: ['groups'], queryFn: () => api<GroupSummary[]>('/groups') })
  const groups = q.data ?? []
  const upcoming = groups
    .filter((g) => g.status !== 'revealed')
    .map((g) => daysUntil(g.gift_at))
    .sort((a, b) => a - b)[0]

  return (
    <>
      <TopBar
        title={<Logo />}
        right={
          <>
            <ThemeToggle />
            <Link className="icon-btn" to="/profile" aria-label={tr('Профиль')}>
              <IconUserCircle />
            </Link>
          </>
        }
      />
      <div className="hero">
        <h2>
          {tr('Привет,')} <span className="gold">{me?.name}</span>
        </h2>
        <p style={{ marginBottom: 0 }}>{tr('Тайный Санта без хаоса в чатах')}</p>
        <div className="hero-stats">
          <div>
            <b>{groups.length}</b>
            <span>{groups.length === 1 ? tr('группа') : tr('групп')}</span>
          </div>
          <div>
            <b>{upcoming ?? '-'}</b>
            <span>{tr('дн. до вручения')}</span>
          </div>
        </div>
      </div>

      <NewBadges />
      {!me?.has_gift_profile && (
        <Link to="/quiz" className="group-row">
          <span className="tile"><IconSparkles /></span>
          <div className="grow">
            <div className="title">{tr('Пройдите анкету за минуту')}</div>
            <div className="meta">{tr('Ваш Санта получит подсказку, что вам подарить')}</div>
          </div>
          <IconChevronRight className="chev" />
        </Link>
      )}

      <div className="row between" style={{ margin: '24px 4px 10px' }}>
        <span className="section-title" style={{ margin: 0 }}>{tr('Мои группы')}</span>
        <Link className="btn primary sm" to="/new">
          <IconPlus size={18} /> {tr('Создать')}
        </Link>
      </div>
      {q.isLoading && <Spinner />}
      <ErrorText error={q.error} />
      {groups.length === 0 && !q.isLoading && (
        <div className="card center stack">
          <IconGift size={36} className="accent" style={{ margin: '0 auto' }} />
          <strong>{tr('Пока нет групп')}</strong>
          <span className="small muted">{tr('Создайте свою или откройте ссылку-приглашение от организатора.')}</span>
          <Link className="btn primary block" to="/new"><IconPlus size={20} /> {tr('Создать группу')}</Link>
        </div>
      )}
      {groups.map((g) => (
        <Link key={g.id} to={`/g/${g.id}`} className="group-row">
          <span className={`tile${g.status === 'drawn' ? ' hot' : ''}`}><IconGift /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row between" style={{ gap: 8 }}>
              <span className="title ellipsis">{g.title}</span>
              <span className={`badge${g.status === 'drawn' ? ' red' : ''}`}>{tr(STATUS_TEXT[g.status])}</span>
            </div>
            <div className="meta">
              <span className="row" style={{ gap: 4 }}><IconUsers size={14} /> {g.members_count}</span>
              <span>{budget(g.budget_min, g.budget_max, g.currency)}</span>
              <span>{tr('Вручение')} {date(g.gift_at)}</span>
            </div>
            <div className="next">{nextStep(g)}</div>
          </div>
          <IconChevronRight className="chev" />
        </Link>
      ))}
    </>
  )
}

export default function Home() {
  const { me, loading } = useAuth()
  if (loading) return <Spinner />
  return me ? <Groups /> : <Landing />
}
