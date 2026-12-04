import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { IconSend } from '@tabler/icons-react'
import { api } from '../../lib/api'
import type { ChatMessage } from '../../lib/api'
import { time } from '../../lib/format'
import { ErrorText, TopBar } from '../../components/ui'
import { useGroup } from './GroupLayout'

/** Spec 006: two chats per person. "recipient": I am the Santa. "santa": I talk to my Santa. */
export default function Chat() {
  const { group: g } = useGroup()
  const { chat = 'santa' } = useParams()
  const role = chat === 'recipient' ? 'recipient' : 'santa'
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState<unknown>(null)
  const lastId = useRef(0)
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => {
    lastId.current = 0
    setMessages([])
    let alive = true
    const poll = async () => {
      try {
        const fresh = await api<ChatMessage[]>(`/groups/${g.id}/chat/${role}?after=${lastId.current}`)
        if (!alive || fresh.length === 0) return
        lastId.current = fresh[fresh.length - 1].id
        setMessages((m) => [...m, ...fresh.filter((x) => !m.some((y) => y.id === x.id))])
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

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    setError(null)
    try {
      const m = await api<ChatMessage>(`/groups/${g.id}/chat/${role}`, { body: { body } })
      setText('')
      lastId.current = Math.max(lastId.current, m.id)
      setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]))
    } catch (err) {
      setError(err)
    }
  }

  const title = role === 'recipient' ? 'Чат с подопечным' : 'Чат с моим Сантой'
  const hint =
    role === 'recipient'
      ? 'Подопечный не знает, кто вы. Не подписывайтесь, чтобы сохранить сюрприз.'
      : 'Ваш Санта анонимен. Можно подсказать, что вам хочется.'

  return (
    <div style={{ marginBottom: -72 }}>
      <TopBar title={title} back={role === 'recipient' ? `/g/${g.id}/recipient` : `/g/${g.id}`} />
      <div className="note small" style={{ marginBottom: 12 }}>{hint}</div>
      <div className="chat">
        {messages.length === 0 && <p className="muted center small">Сообщений пока нет</p>}
        {messages.map((m) => (
          <div key={m.id} className={`bubble${m.mine ? ' mine' : ''}`}>
            {m.body}
            <time>{time(m.created_at)}</time>
          </div>
        ))}
        <ErrorText error={error} />
        <div ref={bottom} />
      </div>
      <div className="composer" style={{ zIndex: 7 }}>
        <form onSubmit={send}>
          <input
            className="input grow"
            maxLength={1000}
            placeholder="Сообщение"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Сообщение"
          />
          <button className="btn primary" aria-label="Отправить" disabled={!text.trim()}>
            <IconSend size={20} />
          </button>
        </form>
      </div>
    </div>
  )
}
