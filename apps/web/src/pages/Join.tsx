import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { IconCalendarEvent, IconGift, IconUsers, IconWallet } from '@tabler/icons-react'
import { api } from '../api/client'
import type { GroupSummary, InvitePreview } from '../api/types'
import { useAuth } from '../lib/auth'
import { budget, dateTime } from '../lib/format'
import { RETURN_KEY } from '../features/profile/quizStore'
import { ErrorText, Spinner, TopBar } from '../components/ui'
import { tr } from '../lib/i18n'
import { LangSwitch } from '../components/brand/LangSwitch'

export default function Join() {
  const { code = '' } = useParams()
  const { me, loading } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const q = useQuery({ queryKey: ['invite', code], queryFn: () => api<InvitePreview>(`/invites/${code}`) })

  const join = async (sitOut = false) => {
    if (!me) {
      localStorage.setItem(RETURN_KEY, `/join/${code}`)
      navigate('/login')
      return
    }
    setBusy(true)
    try {
      const g = await api<GroupSummary>(`/invites/${code}/join`, { method: 'POST', body: { sit_out: sitOut } })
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
        <TopBar title={tr('Приглашение')} back="/" right={<LangSwitch />} />
        <ErrorText error={q.error} />
      </>
    )
  const g = q.data
  return (
    <>
      <TopBar title={tr('Приглашение')} back="/" right={<LangSwitch />} />
      <div className="hero">
        <IconGift size={36} className="accent" />
        <h2>{g.title}</h2>
        <p>{tr('{name} зовет вас в Тайного Санту', { name: g.organizer_name })}</p>
      </div>
      <div className="card stack">
        <div className="row"><IconWallet size={20} /> {tr('Бюджет подарка:')} <strong>{budget(g.budget_min, g.budget_max, g.currency)}</strong></div>
        <div className="row"><IconCalendarEvent size={20} /> {tr('Жеребьевка:')} {dateTime(g.draw_at)}</div>
        <div className="row"><IconGift size={20} /> {tr('Вручение:')} {dateTime(g.gift_at)}</div>
        <div className="row"><IconUsers size={20} /> {tr('Уже участвуют:')} {g.members_count}</div>
      </div>
      {g.status !== 'open' ? (
        <div className="note bad">{tr('Жеребьевка в этой группе уже прошла, вступить нельзя.')}</div>
      ) : (
        <>
          <p className="small muted">{tr('Нажимая "Вступить", вы соглашаетесь с бюджетом группы.')}</p>
          <button className="btn primary block" disabled={busy} onClick={() => join()}>
            {me ? tr('Вступить') : tr('Войти и вступить')}
          </button>
          {me && (
            <button className="btn ghost block" style={{ marginTop: 8 }} disabled={busy} onClick={() => join(true)}>
              {tr('Вступить, но пропустить этот год')}
            </button>
          )}
          {!me && (
            <Link className="btn ghost block" style={{ marginTop: 8 }} to="/quiz">{tr('Сначала пройти анкету')}</Link>
          )}
        </>
      )}
      <ErrorText error={error} />
    </>
  )
}
