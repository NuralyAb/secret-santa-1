import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import type { ProfileCard as Card, Question } from '../api/types'
import { useAuth } from '../lib/auth'
import { QUIZ_KEY } from '../features/profile/quizStore'
import { QUESTION_TEXT } from '../features/profile/texts'
import { Bar, ErrorText, Spinner, TopBar } from '../components/ui'
import { ProfileCard } from '../features/profile/ProfileCard'
import { tr } from '../lib/i18n'
import { LangSwitch } from '../components/brand/LangSwitch'

type Answers = Record<string, string | string[]>

/** Spec 012: the quiz runs before sign-up; answers wait in localStorage. */
export default function Quiz() {
  const { me, refresh } = useAuth()
  const navigate = useNavigate()
  const q = useQuery({ queryKey: ['questions'], queryFn: () => api<{ questions: Question[] }>('/profile/questions') })
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Answers>(() => {
    try {
      return JSON.parse(localStorage.getItem(QUIZ_KEY) ?? '{}')
    } catch {
      return {}
    }
  })
  const [result, setResult] = useState<Card | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    localStorage.setItem(QUIZ_KEY, JSON.stringify(answers))
  }, [answers])

  if (q.isLoading) return <Spinner />
  if (q.error || !q.data) return <ErrorText error={q.error} />
  const questions = q.data.questions

  if (result) {
    return (
      <>
        <TopBar title={tr('Ваш подарочный тип')} back="/" right={<LangSwitch />} />
        <ProfileCard card={result} title={tr('Ваш тип')} />
        <p className="muted small">{tr('Санта увидит этот профиль как подсказку. Скрыть или пройти заново можно в профиле.')}</p>
        {me ? (
          <button className="btn primary block" onClick={() => navigate('/')}>{tr('Готово')}</button>
        ) : (
          <Link className="btn primary block" to="/login">{tr('Сохранить и войти')}</Link>
        )}
      </>
    )
  }

  const cur = questions[step]
  const text = QUESTION_TEXT[cur.key]
  const value = answers[cur.key]
  const canNext = cur.optional || cur.type === 'multi' || value !== undefined

  const setSingle = (opt: string) => {
    setAnswers((a) => ({ ...a, [cur.key]: opt }))
    if (step < questions.length - 1) setTimeout(() => setStep((s) => s + 1), 150)
  }
  const toggleMulti = (opt: string) => {
    const list = Array.isArray(value) ? value : []
    const next = list.includes(opt) ? list.filter((x) => x !== opt) : [...list, opt]
    if (cur.max && next.length > cur.max) return
    setAnswers((a) => ({ ...a, [cur.key]: next }))
  }

  const finish = async () => {
    setBusy(true)
    setError(null)
    try {
      const clean = Object.fromEntries(Object.entries(answers).filter(([, v]) => v !== '' && v !== undefined))
      if (me) {
        const saved = await api<Card>('/me/gift-profile', { method: 'PUT', body: { answers: clean, visible_to_santa: true } })
        localStorage.removeItem(QUIZ_KEY)
        await refresh()
        setResult(saved)
      } else {
        setResult(await api<Card>('/profile/preview', { body: { answers: clean } }))
      }
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  const last = step === questions.length - 1
  return (
    <>
      <TopBar title={tr('Вопрос {n} из {total}', { n: step + 1, total: questions.length })} back="/" right={<LangSwitch />} />
      <Bar value={step + 1} total={questions.length} tone="red" />
      <h2 style={{ margin: '20px 0 4px' }}>{tr(text.title)}</h2>
      {text.hint && <p className="muted" style={{ marginTop: 0 }}>{tr(text.hint)}</p>}

      <div className="stack" style={{ marginTop: 16 }}>
        {cur.type === 'single' &&
          cur.options?.map((o) => (
            <button key={o} className={`option${value === o ? ' on' : ''}`} onClick={() => setSingle(o)}>
              {tr(text.options[o])}
            </button>
          ))}
        {cur.type === 'multi' && (
          <div className="chips">
            {cur.options?.map((o) => (
              <button
                key={o}
                className={`chip${Array.isArray(value) && value.includes(o) ? ' on' : ''}`}
                onClick={() => toggleMulti(o)}
              >
                {tr(text.options[o])}
              </button>
            ))}
          </div>
        )}
        {cur.extra_text && (
          <input
            className="input"
            placeholder={tr('Аллергии, если есть')}
            maxLength={200}
            value={(answers[cur.extra_text] as string) ?? ''}
            onChange={(e) => setAnswers((a) => ({ ...a, [cur.extra_text!]: e.target.value }))}
          />
        )}
        {cur.type === 'text' && (
          <textarea
            className="textarea"
            maxLength={cur.max}
            placeholder={tr('Например: билет на концерт любимой группы')}
            value={(value as string) ?? ''}
            onChange={(e) => setAnswers((a) => ({ ...a, [cur.key]: e.target.value }))}
          />
        )}
      </div>

      <ErrorText error={error} />
      <div className="row" style={{ marginTop: 24 }}>
        {step > 0 && (
          <button className="btn ghost" onClick={() => setStep((s) => s - 1)}>{tr('Назад')}</button>
        )}
        {last ? (
          <button className="btn primary grow" disabled={busy} onClick={finish}>{tr('Узнать результат')}</button>
        ) : (
          <button className="btn pine grow" disabled={!canNext} onClick={() => setStep((s) => s + 1)}>
            {cur.optional && !value ? tr('Пропустить') : tr('Дальше')}
          </button>
        )}
      </div>
    </>
  )
}
