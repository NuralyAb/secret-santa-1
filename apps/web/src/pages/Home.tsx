import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { IconChevronRight, IconGift, IconPlus, IconSparkles, IconUserCircle, IconUsers } from '@tabler/icons-react'
import { api } from '../lib/api'
import type { GroupSummary } from '../lib/api'
import { useAuth } from '../lib/auth'
import { budget, date, daysUntil } from '../lib/format'
import { STATUS_TEXT } from '../lib/texts'
import { ErrorText, Spinner, TopBar } from '../components/ui'
import { tr } from '../lib/i18n'
import { LangSwitch } from '../components/LangSwitch'

function Landing() {
  return (
    <>
      <div className="lang-bar">
        <LangSwitch />
      </div>
      <div className="hero" style={{ marginTop: 12 }}>
        <IconGift size={40} className="accent" />
        <h2>
          {tr('Тайный Санта')} <span className="gold">{tr('без хаоса')}</span> {tr('в чатах')}
        </h2>
        <p>{tr('Жеребьевка за секунду, вишлисты, анонимный чат и подсказки, что подарить именно этому человеку.')}</p>
        <div className="stack">
          <Link className="btn primary block" to="/quiz">{tr('Узнать свой подарочный тип')}</Link>
          <Link className="btn ghost block" to="/login">{tr('Войти')}</Link>
        </div>
      </div>
      <div className="card">
        <h3>{tr('Как это работает')}</h3>
        <ol className="muted" style={{ paddingLeft: 20, margin: 0, lineHeight: 1.7 }}>
          <li>{tr('Организатор создает группу с бюджетом и датами')}</li>
          <li>{tr('Участники вступают по ссылке и заполняют вишлист')}</li>
          <li>{tr('Жеребьевка проходит на сервере, пару видит только Санта')}</li>
          <li>{tr('Санта пишет подопечному анонимно и проверяет подарок по фото')}</li>
        </ol>
      </div>
    </>
  )
}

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
        title="SantaMatch"
        right={
          <Link className="icon-btn" to="/profile" aria-label={tr('Профиль')}>
            <IconUserCircle />
          </Link>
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
