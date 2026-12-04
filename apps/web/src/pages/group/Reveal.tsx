import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, API_URL, tokenStore } from '../../lib/api'
import type { RevealPair } from '../../lib/api'
import { Avatar, ErrorText, Spinner, TopBar } from '../../components/ui'
import { useGroup } from './GroupLayout'

type Vote = { yes: number; no: number; total: number; revealed: boolean }

/** Photos are behind auth, so load them as blobs. */
function AuthImage({ path, alt }: { path: string; alt: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let url: string | null = null
    fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${tokenStore.get() ?? ''}` } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b) {
          url = URL.createObjectURL(b)
          setSrc(url)
        }
      })
      .catch(() => undefined)
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [path])
  return src ? <img src={src} alt={alt} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 12 }} /> : null
}

export default function Reveal() {
  const { group: g, refetch } = useGroup()
  const [vote, setVote] = useState<Vote | null>(null)
  const [error, setError] = useState<unknown>(null)
  const revealed = g.status === 'revealed'
  const pairs = useQuery({
    queryKey: ['reveal', g.id],
    queryFn: () => api<RevealPair[]>(`/groups/${g.id}/reveal`),
    enabled: revealed,
  })

  const cast = async (v: boolean) => {
    setError(null)
    try {
      const r = await api<Vote>(`/groups/${g.id}/reveal/vote`, { body: { vote: v } })
      setVote(r)
      if (r.revealed) refetch()
    } catch (e) {
      setError(e)
    }
  }

  if (!revealed) {
    return (
      <>
        <TopBar title="Раскрытие" back={`/g/${g.id}`} />
        <div className="hero">
          <h2>Раскрыть, кто кому дарил?</h2>
          <p>Имена откроются, если за это проголосует больше половины группы.</p>
          {g.reveal_vote_open ? (
            <div className="row">
              <button className="btn primary grow" onClick={() => cast(true)}>Да, раскрыть</button>
              <button className="btn ghost grow" onClick={() => cast(false)}>Нет</button>
            </div>
          ) : (
            <p className="small">Голосование еще не началось.</p>
          )}
        </div>
        {vote && (
          <div className="note">
            Голоса: за {vote.yes}, против {vote.no}, всего участников {vote.total}.
          </div>
        )}
        <ErrorText error={error} />
      </>
    )
  }

  if (pairs.isLoading) return <Spinner />
  const list = pairs.data ?? []
  const n = list.length
  return (
    <>
      <TopBar title="Кто кому дарил" back={`/g/${g.id}`} />
      <div className="circle" aria-hidden>
        {list.map((p, i) => {
          const angle = (i / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2
          return (
            <div
              key={p.giver.user_id}
              className="node"
              style={{ left: `${50 + 40 * Math.cos(angle)}%`, top: `${50 + 40 * Math.sin(angle)}%`, animationDelay: `${i * 0.25}s` }}
            >
              <Avatar name={p.giver.name} url={p.giver.avatar_url} size={44} />
              <span className="ellipsis" style={{ maxWidth: 84 }}>{p.giver.name}</span>
            </div>
          )
        })}
      </div>
      <div className="card list">
        {list.map((p) => (
          <div className="list-item" key={p.giver.user_id}>
            <Avatar name={p.giver.name} url={p.giver.avatar_url} size={36} />
            <div className="grow small">
              <strong>{p.giver.name}</strong> дарил(а) <strong>{p.receiver.name}</strong>
            </div>
            {p.photo_url && <AuthImage path={p.photo_url} alt={`Подарок для ${p.receiver.name}`} />}
          </div>
        ))}
      </div>
      <ErrorText error={pairs.error} />
    </>
  )
}
