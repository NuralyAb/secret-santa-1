import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, tokenStore } from '../lib/api'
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

  const [pw, setPw] = useState('')
  const [currentPw, setCurrentPw] = useState('')
  const [pwSaved, setPwSaved] = useState(false)

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      const r = await api<{ token: string }>('/me/password', {
        method: 'PUT',
        body: { password: pw, current_password: me?.has_password ? currentPw : null },
      })
      tokenStore.set(r.token) // other sessions are signed out, this one keeps going
      setPw('')
      setCurrentPw('')
      await refresh()
      setPwSaved(true)
      setTimeout(() => setPwSaved(false), 1500)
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
        <Link className="btn primary block" to="/quiz">Пройти анкету</Link>
      )}

      {me?.has_email && (
        <>
          <div className="section-title">Пароль</div>
          <form className="card stack" onSubmit={savePassword}>
            {!me.has_password && (
              <p className="small muted" style={{ margin: 0 }}>Задайте пароль, чтобы входить без кода из письма.</p>
            )}
            {me.has_password && (
              <Field label="Текущий пароль">
                <input className="input" type="password" required autoComplete="current-password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
              </Field>
            )}
            <Field label="Новый пароль" hint="Минимум 8 символов. Другие устройства выйдут из аккаунта.">
              <input className="input" type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </Field>
            <button className="btn pine block">{pwSaved ? 'Пароль сохранен' : me.has_password ? 'Сменить пароль' : 'Задать пароль'}</button>
          </form>
        </>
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
