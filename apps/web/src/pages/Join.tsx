import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { IconCalendarEvent, IconGift, IconUsers, IconWallet } from '@tabler/icons-react'
import { api } from '../lib/api'
import type { GroupSummary, InvitePreview } from '../lib/api'
import { useAuth } from '../lib/auth'
import { budget, dateTime } from '../lib/format'
import { RETURN_KEY } from '../lib/quizStore'
import { ErrorText, Spinner, TopBar } from '../components/ui'

export default function Join() {
  const { code = '' } = useParams()
  const { me, loading } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const q = useQuery({ queryKey: ['invite', code], queryFn: () => api<InvitePreview>(`/invites/${code}`) })

  const join = async () => {
    if (!me) {
      localStorage.setItem(RETURN_KEY, `/join/${code}`)
      navigate('/login')
      return
    }
    setBusy(true)
    try {
      const g = await api<GroupSummary>(`/invites/${code}/join`, { method: 'POST' })
      navigate(`/g/${g.id}`, { replace: true })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  if (q.isLoading || loading) return <Spinner />
  if (q.error || !q.data)
    return (
      <>
        <TopBar title="Приглашение" back="/" />
        <ErrorText error={q.error} />
      </>
    )
  const g = q.data
  return (
    <>
      <TopBar title="Приглашение" back="/" />
      <div className="hero">
        <IconGift size={36} className="accent" />
        <h2>{g.title}</h2>
        <p>{g.organizer_name} зовет вас в Тайного Санту</p>
      </div>
      <div className="card stack">
        <div className="row"><IconWallet size={20} /> Бюджет подарка: <strong>{budget(g.budget_min, g.budget_max, g.currency)}</strong></div>
        <div className="row"><IconCalendarEvent size={20} /> Жеребьевка: {dateTime(g.draw_at)}</div>
        <div className="row"><IconGift size={20} /> Вручение: {dateTime(g.gift_at)}</div>
        <div className="row"><IconUsers size={20} /> Уже участвуют: {g.members_count}</div>
      </div>
      {g.status !== 'open' ? (
        <div className="note bad">Жеребьевка в этой группе уже прошла, вступить нельзя.</div>
      ) : (
        <>
          <p className="small muted">Нажимая "Вступить", вы соглашаетесь с бюджетом группы.</p>
          <button className="btn primary block" disabled={busy} onClick={join}>
            {me ? 'Вступить' : 'Войти и вступить'}
          </button>
          {!me && (
            <Link className="btn ghost block" style={{ marginTop: 8 }} to="/quiz">Сначала пройти анкету</Link>
          )}
        </>
      )}
      <ErrorText error={error} />
    </>
  )
}
