import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import type { TokenOut } from '../api/types'
import { useAuth } from '../lib/auth'
import { RETURN_KEY } from '../features/profile/quizStore'
import { ErrorText, Field, Spinner, TopBar } from '../components/ui'
import { tr } from '../lib/i18n'
import { LangSwitch } from '../components/brand/LangSwitch'

type Mode = 'login' | 'register' | 'code'

export default function Login() {
  const { me, loading, signIn } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const tokenTried = useRef(false)

  useEffect(() => {
    if (loading || !me) return
    const back = localStorage.getItem(RETURN_KEY)
    localStorage.removeItem(RETURN_KEY)
    navigate(back || '/', { replace: true })
  }, [loading, me, navigate])

  useEffect(() => {
    const token = params.get('token')
    if (!token || tokenTried.current) return
    tokenTried.current = true
    setBusy(true)
    api<TokenOut>('/auth/email/verify', { body: { token } })
      .then(signIn)
      .catch(setError)
      .finally(() => setBusy(false))
  }, [params, signIn])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const switchMode = (m: Mode) => {
    setMode(m)
    setError(null)
    setSent(false)
  }

  const submitPassword = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const t =
        mode === 'register'
          ? await api<TokenOut>('/auth/register', { body: { email, password, name } })
          : await api<TokenOut>('/auth/login', { body: { email, password } })
      await signIn(t)
    })
  }

  const startCode = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const r = await api<{ sent: boolean; dev_code: string | null }>('/auth/email/start', { body: { email } })
      setSent(true)
      if (r.dev_code) setCode(r.dev_code) // local dev and demo only (DEV_LOGIN)
    })
  }

  const verifyCode = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => signIn(await api<TokenOut>('/auth/email/verify', { body: { email, code } })))
  }

  if (loading) return <Spinner />

  const emailField = (
    <Field label={tr('Почта')}>
      <input
        className="input"
        type="email"
        inputMode="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="name@example.com"
      />
    </Field>
  )

  return (
    <>
      <TopBar title={mode === 'register' ? tr('Регистрация') : tr('Вход')} back="/" right={<LangSwitch />} />
      <div className="card">
        <div className="seg" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => switchMode('login')}>
            {tr('Вход')}
          </button>
          <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'on' : ''} onClick={() => switchMode('register')}>
            {tr('Регистрация')}
          </button>
        </div>

        {mode !== 'code' && (
          <form className="stack" onSubmit={submitPassword}>
            {mode === 'register' && (
              <Field label={tr('Имя, которое увидят участники')}>
                <input className="input" required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
            )}
            {emailField}
            <Field label={tr('Пароль')} hint={mode === 'register' ? tr('Минимум 8 символов') : undefined}>
              <input
                className="input"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                maxLength={128}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <button className="btn primary block" disabled={busy}>
              {mode === 'register' ? tr('Создать аккаунт') : tr('Войти')}
            </button>
            <button type="button" className="link-btn" onClick={() => switchMode('code')}>
              {mode === 'register' ? tr('Войти по коду из письма') : tr('Забыли пароль? Войти по коду из письма')}
            </button>
          </form>
        )}

        {mode === 'code' && !sent && (
          <form className="stack" onSubmit={startCode}>
            <p className="muted small" style={{ margin: 0 }}>
              {tr('Пришлем код на почту. После входа пароль можно задать в профиле.')}
            </p>
            {emailField}
            <button className="btn primary block" disabled={busy || !email}>{tr('Получить код')}</button>
          </form>
        )}

        {mode === 'code' && sent && (
          <form className="stack" onSubmit={verifyCode}>
            <p className="muted" style={{ margin: 0 }}>
              {tr('Мы отправили код на')} <strong>{email}</strong>{tr('. Можно также открыть ссылку из письма.')}
            </p>
            <Field label={tr('Код из письма')}>
              <input
                className="input code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
            <button className="btn primary block" disabled={busy || code.length !== 6}>{tr('Войти')}</button>
            <button type="button" className="btn ghost block" onClick={() => setSent(false)}>{tr('Другая почта')}</button>
          </form>
        )}
        <ErrorText error={error} />
      </div>
      <p className="small muted center">{tr('В Telegram вход происходит автоматически.')}</p>
    </>
  )
}
