import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { IconGift, IconPlus, IconUserCircle, IconUsers } from '@tabler/icons-react'
import { api } from '../lib/api'
import type { GroupSummary } from '../lib/api'
import { useAuth } from '../lib/auth'
import { budget, date, daysUntil } from '../lib/format'
import { STATUS_TEXT } from '../lib/texts'
import { ErrorText, Spinner, TopBar } from '../components/ui'

function Landing() {
  return (
    <>
      <div className="hero" style={{ marginTop: 24 }}>
        <IconGift size={40} className="accent" />
        <h2>
          Тайный Санта <span className="gold">без хаоса</span> в чатах
        </h2>
        <p>Жеребьевка за секунду, вишлисты, анонимный чат и подсказки, что подарить именно этому человеку.</p>
        <div className="stack">
          <Link className="btn primary block" to="/quiz">Узнать свой подарочный тип</Link>
          <Link className="btn ghost block" to="/login">Войти</Link>
        </div>
      </div>
      <div className="card">
        <h3>Как это работает</h3>
        <ol className="muted" style={{ paddingLeft: 20, margin: 0, lineHeight: 1.7 }}>
          <li>Организатор создает группу с бюджетом и датами</li>
          <li>Участники вступают по ссылке и заполняют вишлист</li>
          <li>Жеребьевка проходит на сервере, пару видит только Санта</li>
          <li>Санта пишет подопечному анонимно и проверяет подарок по фото</li>
        </ol>
      </div>
    </>
  )
}

function Groups() {
  const { me } = useAuth()
  const q = useQuery({ queryKey: ['groups'], queryFn: () => api<GroupSummary[]>('/groups') })
  return (
    <>
      <TopBar
        title={`Привет, ${me?.name ?? ''}`}
        right={
          <Link className="icon-btn" to="/profile" aria-label="Профиль">
            <IconUserCircle />
          </Link>
        }
      />
      {!me?.has_gift_profile && (
        <Link to="/quiz" className="card festive row" style={{ textDecoration: 'none', color: 'inherit' }}>
          <IconGift className="accent" />
          <div className="grow">
            <strong>Пройдите анкету за минуту</strong>
            <div className="small muted">Ваш Санта получит подсказку, что вам подарить</div>
          </div>
        </Link>
      )}
      <Link className="btn primary block" to="/new" style={{ margin: '8px 0 4px' }}>
        <IconPlus size={20} /> Создать группу
      </Link>
      <div className="section-title">Мои группы</div>
      {q.isLoading && <Spinner />}
      <ErrorText error={q.error} />
      {q.data?.length === 0 && (
        <div className="card center muted">
          Пока нет групп. Создайте свою или откройте ссылку-приглашение от организатора.
        </div>
      )}
      {q.data?.map((g) => (
        <Link key={g.id} to={`/g/${g.id}`} className="card" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
          <div className="row between">
            <strong className="ellipsis">{g.title}</strong>
            <span className={`badge${g.status === 'drawn' ? ' gold' : ''}`}>{STATUS_TEXT[g.status]}</span>
          </div>
          <div className="row small muted wrap" style={{ marginTop: 8 }}>
            <span className="row" style={{ gap: 4 }}><IconUsers size={16} /> {g.members_count}</span>
            <span>{budget(g.budget_min, g.budget_max, g.currency)}</span>
            <span>Вручение {date(g.gift_at)}, через {daysUntil(g.gift_at)} дн.</span>
          </div>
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
