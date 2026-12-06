import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, tokenStore } from '../api/client'
import type { GiftProfile } from '../api/types'
import { useAuth } from '../lib/auth'
import { Avatar, ErrorText, Field, TopBar } from '../components/ui'
import { ProfileCard } from '../features/profile/ProfileCard'
import { LANGS, tr, useLang } from '../lib/i18n'
import { useChangeLang } from '../components/brand/LangSwitch'
import { ThemeChips } from '../components/brand/ThemeSwitch'
import { Achievements } from '../features/achievements/Badges'
import { Stars } from '../features/rating/Rating'
import type { MyRatings } from '../api/types'
import { AnonymityLink } from '../components/AnonymityLink'

export default function Profile() {
  const { me, refresh, signOut } = useAuth()
  const lang = useLang()
  const changeLang = useChangeLang()
  const navigate = useNavigate()
  const [name, setName] = useState(me?.name ?? '')
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState(false)
  const ratings = useQuery({ queryKey: ['my-ratings'], queryFn: () => api<MyRatings>('/me/ratings') })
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

  const [photoBusy, setPhotoBusy] = useState(false)
  const uploadPhoto = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    setPhotoBusy(true)
    try {
      const form = new FormData()
      form.append('photo', file)
      await api('/me/avatar', { method: 'PUT', form })
      await refresh()
    } catch (err) {
      setError(err)
    } finally {
      setPhotoBusy(false)
    }
  }
  const removePhoto = async () => {
    setError(null)
    try {
      await api('/me/avatar', { method: 'DELETE' })
      await refresh()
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
    if (!confirm(tr('Удалить аккаунт? Вы выйдете из всех групп до жеребьевки, данные будут стерты.'))) return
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
      <TopBar title={tr('Профиль')} back="/" />
      <div className="card row profile-photo">
        <Avatar name={me?.name ?? ''} url={me?.avatar_url} size={72} />
        <div className="stack" style={{ gap: 8 }}>
          <label className={`btn ghost${photoBusy ? ' disabled' : ''}`}>
            {photoBusy ? tr('Загружаем фото') : me?.avatar_url ? tr('Сменить фото') : tr('Добавить фото')}
            <input type="file" accept="image/*" hidden disabled={photoBusy}
              onChange={(e) => { uploadPhoto(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {me?.avatar_url && <button type="button" className="btn ghost small" onClick={removePhoto}>{tr('Убрать фото')}</button>}
        </div>
      </div>
      <form className="card stack" onSubmit={saveName}>
        <Field label={tr('Имя, которое видят участники')}>
          <input className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <button className="btn pine block">{saved ? tr('Сохранено') : tr('Сохранить')}</button>
      </form>

      <div className="section-title">{tr('Язык')}</div>
      <div className="chips" style={{ marginBottom: 12 }}>
        {LANGS.map((l) => (
          <button key={l.key} className={`chip${lang === l.key ? ' on' : ''}`} onClick={() => changeLang(l.key)}>
            {l.label}
          </button>
        ))}
      </div>

      <div className="section-title">{tr('Тема')}</div>
      <div style={{ marginBottom: 12 }}>
        <ThemeChips />
      </div>

      {gp.data ? (
        <>
          <ProfileCard card={gp.data} title={tr('Мой подарочный тип')} />
          <label className="row card small">
            <input type="checkbox" checked={gp.data.visible_to_santa} onChange={(e) => setVisible(e.target.checked)} />
            {tr('Показывать профиль моему Санте')}
          </label>
          <Link className="btn ghost block" to="/quiz">{tr('Пройти анкету заново')}</Link>
        </>
      ) : (
        <Link className="btn primary block" to="/quiz">{tr('Пройти анкету')}</Link>
      )}

      <Achievements />
      {ratings.data && (ratings.data.as_santa.count > 0 || ratings.data.as_receiver.count > 0) && (
        <div className="card stack small">
          <div className="muted">{tr('Ваши оценки видите только вы.')}</div>
          {([['as_santa', 'Как Санта'], ['as_receiver', 'Как получатель']] as const).map(([k, label]) => {
            const r = ratings.data[k]
            return (
              <div className="row between" key={k}>
                <span>{tr(label)}</span>
                {r.average != null ? (
                  <span className="row" style={{ gap: 6 }}><Stars value={Math.round(r.average)} label={tr(label)} /> {r.average}</span>
                ) : (
                  <span className="muted">{tr('Оценок: {n}', { n: r.count })}</span>
                )}
              </div>
            )
          })}
        </div>
      )}
      <AnonymityLink />

      {me?.has_email && (
        <>
          <div className="section-title">{tr('Пароль')}</div>
          <form className="card stack" onSubmit={savePassword}>
            {!me.has_password && (
              <p className="small muted" style={{ margin: 0 }}>{tr('Задайте пароль, чтобы входить без кода из письма.')}</p>
            )}
            {me.has_password && (
              <Field label={tr('Текущий пароль')}>
                <input className="input" type="password" required autoComplete="current-password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
              </Field>
            )}
            <Field label={tr('Новый пароль')} hint={tr('Минимум 8 символов. Другие устройства выйдут из аккаунта.')}>
              <input className="input" type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </Field>
            <button className="btn pine block">{pwSaved ? tr('Пароль сохранен') : me.has_password ? tr('Сменить пароль') : tr('Задать пароль')}</button>
          </form>
        </>
      )}

      <div className="section-title">{tr('Аккаунт')}</div>
      <div className="card stack">
        <button className="btn ghost block" onClick={() => { signOut(); navigate('/', { replace: true }) }}>{tr('Выйти')}</button>
        <button className="btn ghost block" style={{ color: 'var(--red)' }} onClick={deleteAccount}>{tr('Удалить аккаунт')}</button>
      </div>
      <ErrorText error={error} />
    </>
  )
}
