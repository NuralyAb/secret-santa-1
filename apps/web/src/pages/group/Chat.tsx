import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { IconAlertTriangle, IconSend } from '@tabler/icons-react'
import { api, ApiError } from '../../api/client'
import type { ChatMessage, QuickQuestion, SpoilerCheck } from '../../api/types'
import { time } from '../../lib/format'
import { ErrorText, TopBar } from '../../components/ui'
import { useGroup } from './GroupLayout'
import { currentLang, tr } from '../../lib/i18n'
import { AnonymityLink } from '../../components/AnonymityLink'

/** Spec 006: two chats per person. "recipient": I am the Santa. "santa": I talk to my Santa.
 *  N3: quick questions with one-tap answers. N12: spoiler check before a Santa sends. */
export default function Chat() {
  const { group: g } = useGroup()
  const { chat = 'santa' } = useParams()
  const role = chat === 'recipient' ? 'recipient' : 'santa'
  const iAmSanta = role === 'recipient'
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [warning, setWarning] = useState<SpoilerCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [freeFor, setFreeFor] = useState<number | null>(null)
  const [freeText, setFreeText] = useState('')
  const lastId = useRef(0)
  const bottom = useRef<HTMLDivElement>(null)
  const questions = useQuery({
    queryKey: ['chat-questions', currentLang()],
    queryFn: () => api<{ questions: QuickQuestion[] }>('/chat/questions'),
    enabled: iAmSanta,
  })

  const merge = (fresh: ChatMessage[]) =>
    setMessages((list) => {
      let next = [...list]
      for (const m of fresh) {
        if (next.some((x) => x.id === m.id)) continue
        next.push(m)
        if (m.kind === 'answer' && m.payload?.question_id) {
          next = next.map((q) =>
            q.id === m.payload!.question_id ? { ...q, payload: { ...q.payload, answer: m.body } } : q,
          )
        }
      }
      return next
    })

  useEffect(() => {
    lastId.current = 0
    setMessages([])
    let alive = true
    const poll = async () => {
      try {
        const fresh = await api<ChatMessage[]>(`/groups/${g.id}/chat/${role}?after=${lastId.current}`)
        if (!alive || fresh.length === 0) return
        lastId.current = fresh[fresh.length - 1].id
        merge(fresh)
      } catch (e) {
        if (alive) setError(e)
      }
    }
    poll()
    const t = setInterval(poll, 3000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [g.id, role])

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  const post = async (body: Record<string, unknown>) => {
    const m = await api<ChatMessage>(`/groups/${g.id}/chat/${role}`, { body })
    lastId.current = Math.max(lastId.current, m.id)
    merge([m])
    return m
  }

  const sendText = async (force = false) => {
    const body = text.trim()
    if (!body) return
    setError(null)
    setBusy(true)
    try {
      if (iAmSanta && !force) {
        const check = await api<SpoilerCheck>(`/groups/${g.id}/chat/recipient/check`, { body: { body } })
        if (check.risk !== 'none') {
          setWarning(check)
          return
        }
      }
      await post({ body, force })
      setText('')
      setWarning(null)
    } catch (err) {
      const d = err instanceof ApiError ? (err.data as { detail?: { code?: string; reasons?: string[] } })?.detail : null
      if (d?.code === 'spoiler') setWarning({ risk: 'high', reasons: d.reasons ?? [], suggestion: null })
      else setError(err)
    } finally {
      setBusy(false)
    }
  }

  const ask = async (key: string) => {
    setError(null)
    try {
      await post({ question_key: key })
    } catch (err) {
      setError(err)
    }
  }

  const answer = async (qid: number, option: string) => {
    setError(null)
    try {
      await post({ answer_to: qid, option })
      setFreeFor(null)
      setFreeText('')
    } catch (err) {
      setError(err)
    }
  }

  const title = iAmSanta ? tr('Чат с подопечным') : tr('Чат с моим Сантой')
  const hint = iAmSanta
    ? tr('Подопечный не знает, кто вы. Перед отправкой мы проверим, не выдает ли вас сообщение.')
    : tr('Ваш Санта анонимен. Отвечайте на его вопросы, чтобы он угадал с подарком.')
  const asked = new Set(messages.filter((m) => m.kind === 'question').map((m) => m.payload?.key))

  return (
    <div style={{ marginBottom: -72 }}>
      <TopBar title={title} back={iAmSanta ? `/g/${g.id}/recipient` : `/g/${g.id}`} />
      <div className="note small">
        {hint} <AnonymityLink />
      </div>
      <div className="chat" style={{ paddingBottom: iAmSanta ? 130 : 80 }}>
        {messages.length === 0 && <p className="muted center small">{tr('Сообщений пока нет')}</p>}
        {messages.map((m) => (
          <div key={m.id} className={`bubble${m.mine ? ' mine' : ''}`}>
            {m.kind === 'question' && <span className="tag">{tr('Вопрос')}</span>}
            {m.kind === 'answer' && <span className="tag">{tr('Ответ')}</span>}
            {m.body}
            {m.kind === 'question' && m.payload?.answer && m.mine && (
              <div style={{ marginTop: 6, fontWeight: 700 }}>{m.payload.answer}</div>
            )}
            {m.kind === 'question' && !m.mine && !m.payload?.answer && (
              <>
                <div className="answers">
                  {m.payload?.options?.map((o) =>
                    o.key === 'other' ? (
                      <button key={o.key} onClick={() => setFreeFor(m.id)}>{o.label}</button>
                    ) : (
                      <button key={o.key} onClick={() => answer(m.id, o.key)}>{o.label}</button>
                    ),
                  )}
                </div>
                {freeFor === m.id && (
                  <form
                    className="row"
                    style={{ marginTop: 8 }}
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (freeText.trim()) answer(m.id, freeText.trim())
                    }}
                  >
                    <input className="input" autoFocus maxLength={200} value={freeText} onChange={(e) => setFreeText(e.target.value)} />
                    <button className="btn pine sm">{tr('Ответить')}</button>
                  </form>
                )}
              </>
            )}
            <time>{time(m.created_at)}</time>
          </div>
        ))}
        <ErrorText error={error} />
        <div ref={bottom} />
      </div>

      <div className="composer" style={{ zIndex: 7 }}>
        {warning && (
          <div className={`spoiler note ${warning.risk === 'high' ? 'bad' : ''}`}>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <IconAlertTriangle size={18} style={{ flex: 'none', marginTop: 2 }} />
              <div className="grow">
                <strong>{tr('Сообщение может вас выдать')}</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {warning.reasons.map((r) => <li key={r}>{r}</li>)}
                </ul>
                {warning.suggestion && <div style={{ marginTop: 6 }}>{tr('Вариант:')} {warning.suggestion}</div>}
              </div>
            </div>
            <div className="row wrap" style={{ marginTop: 8 }}>
              <button className="btn ghost sm" onClick={() => setWarning(null)}>{tr('Исправить')}</button>
              {warning.suggestion && (
                <button className="btn pine sm" onClick={() => { setText(warning.suggestion!); setWarning(null) }}>{tr('Взять вариант')}</button>
              )}
              <button className="btn ghost sm" onClick={() => sendText(true)}>{tr('Отправить все равно')}</button>
            </div>
          </div>
        )}
        {iAmSanta && questions.data && (
          <div className="quick" aria-label={tr('Быстрые вопросы')}>
            {questions.data.questions.filter((q) => !asked.has(q.key)).map((q) => (
              <button key={q.key} className="chip" onClick={() => ask(q.key)}>{q.text}</button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            sendText()
          }}
          style={{ paddingTop: 8 }}
        >
          <input
            className="input grow"
            maxLength={1000}
            placeholder={tr('Сообщение')}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setWarning(null)
            }}
            aria-label={tr('Сообщение')}
          />
          <button className="btn primary" aria-label={tr('Отправить')} disabled={!text.trim() || busy}>
            <IconSend size={20} />
          </button>
        </form>
      </div>
    </div>
  )
}
