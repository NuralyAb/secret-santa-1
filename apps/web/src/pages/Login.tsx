import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { TokenOut } from '../lib/api'
import { useAuth } from '../lib/auth'
import { RETURN_KEY } from '../lib/quizStore'
import { ErrorText, Field, Spinner, TopBar } from '../components/ui'

export default function Login() {
  const { me, loading, signIn } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const tokenTried = useRef(false)

  const goNext = () => {
    const back = localStorage.getItem(RETURN_KEY)
    localStorage.removeItem(RETURN_KEY)
    navigate(back || '/', { replace: true })
  }

  useEffect(() => {
    if (!loading && me) goNext()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, me])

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

  const start = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ sent: boolean; dev_code: string | null }>('/auth/email/start', { body: { email } })
      setSent(true)
      if (r.dev_code) setCode(r.dev_code) // local dev and demo only (DEV_LOGIN)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const verify = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await signIn(await api<TokenOut>('/auth/email/verify', { body: { email, code } }))
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <Spinner />

  return (
    <>
      <TopBar title="Вход" back="/" />
      <div className="card">
        {!sent ? (
          <form className="stack" onSubmit={start}>
            <p className="muted" style={{ margin: 0 }}>
              Пароль не нужен: пришлем код на почту. В Telegram вход происходит автоматически.
            </p>
            <Field label="Почта">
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
            <button className="btn primary block" disabled={busy || !email}>Получить код</button>
          </form>
        ) : (
          <form className="stack" onSubmit={verify}>
            <p className="muted" style={{ margin: 0 }}>
              Мы отправили код на <strong>{email}</strong>. Можно также открыть ссылку из письма.
            </p>
            <Field label="Код из письма">
              <input
                className="input code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
            <button className="btn primary block" disabled={busy || code.length !== 6}>Войти</button>
            <button type="button" className="btn ghost block" onClick={() => setSent(false)}>Другая почта</button>
          </form>
        )}
        <ErrorText error={error} />
      </div>
    </>
  )
}
