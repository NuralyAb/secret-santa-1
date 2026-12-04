import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { GiftProfile } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ErrorText, Field, TopBar } from '../components/ui'
import { ProfileCard } from '../components/ProfileCard'

export default function Profile() {
  const { me, refresh, signOut } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState(me?.name ?? '')
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState(false)
  const gp = useQuery({
    queryKey: ['gift-profile'],
    queryFn: () => api<GiftProfile>('/me/gift-profile'),
    enabled: !!me?.has_gift_profile,
  })

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api('/me', { method: 'PATCH', body: { name } })
      await refresh()
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
    } catch (err) {
      setError(err)
    }
  }

  const setVisible = async (visible: boolean) => {
    if (!gp.data) return
    try {
      await api('/me/gift-profile', { method: 'PUT', body: { answers: gp.data.answers, visible_to_santa: visible } })
      gp.refetch()
    } catch (err) {
      setError(err)
    }
  }

  const deleteAccount = async () => {
    if (!confirm('Удалить аккаунт? Вы выйдете из всех групп до жеребьевки, данные будут стерты.')) return
    try {
      await api('/me', { method: 'DELETE' })
      signOut()
      navigate('/', { replace: true })
    } catch (err) {
      setError(err)
    }
  }

  return (
    <>
      <TopBar title="Профиль" back="/" />
      <form className="card stack" onSubmit={saveName}>
        <Field label="Имя, которое видят участники">
          <input className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <button className="btn pine block">{saved ? 'Сохранено' : 'Сохранить'}</button>
      </form>

      {gp.data ? (
        <>
          <ProfileCard card={gp.data} title="Мой подарочный тип" />
          <label className="row card small">
            <input type="checkbox" checked={gp.data.visible_to_santa} onChange={(e) => setVisible(e.target.checked)} />
            Показывать профиль моему Санте
          </label>
          <Link className="btn ghost block" to="/quiz">Пройти анкету заново</Link>
        </>
      ) : (
        <Link className="btn gold block" to="/quiz">Пройти анкету</Link>
      )}

      <div className="section-title">Аккаунт</div>
      <div className="card stack">
        <button className="btn ghost block" onClick={() => { signOut(); navigate('/', { replace: true }) }}>Выйти</button>
        <button className="btn ghost block" style={{ color: 'var(--red)' }} onClick={deleteAccount}>Удалить аккаунт</button>
      </div>
      <ErrorText error={error} />
    </>
  )
}
