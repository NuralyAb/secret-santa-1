import { useEffect, useState } from 'react'
import { IconFlame, IconHeart, IconMoodHappy, IconSparkles, IconTrophy } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, API_URL, tokenStore } from '../../api/client'
import type { BadgeKey, Feed, RevealPair } from '../../api/types'
import { Avatar, ErrorText, Spinner, TopBar } from '../../components/ui'
import { useGroup } from './GroupLayout'
import { tr } from '../../lib/i18n'
import { BadgeIcons, useGroupBadges } from '../../features/achievements/Badges'
import { Stars } from '../../features/rating/Rating'
import { RevealShow } from '../../features/celebrate/RevealShow'
import { YearCard } from '../../features/celebrate/YearCard'
import { IconPlayerPlay } from '@tabler/icons-react'

type Vote = { yes: number; no: number; total: number; revealed: boolean }

const REACTIONS = [
  { key: 'heart', icon: IconHeart, label: 'Нравится' },
  { key: 'fire', icon: IconFlame, label: 'Огонь' },
  { key: 'laugh', icon: IconMoodHappy, label: 'Смешно' },
  { key: 'wow', icon: IconSparkles, label: 'Вау' },
]

/** Spec 019 (N5): the group feed after reveal. */
function FeedList({ groupId, badges }: { groupId: string; badges: Map<string, BadgeKey[]> }) {
  const qc = useQueryClient()
  const me = useQuery({ queryKey: ['me-id'], queryFn: () => api<{ id: string }>('/me') })
  const q = useQuery({ queryKey: ['feed', groupId], queryFn: () => api<Feed>(`/groups/${groupId}/feed`) })
  const [error, setError] = useState<unknown>(null)
  const run = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
      qc.invalidateQueries({ queryKey: ['feed', groupId] })
    } catch (e) {
      setError(e)
    }
  }
  if (!q.data) return null
  return (
    <>
      <div className="section-title">{tr('Лента подарков')}</div>
      {q.data.items.map((it) => {
        const winner = q.data!.winner === it.key
        return (
          <div key={it.key} className={`card${winner ? ' winner' : ''}`}>
            {winner && (
              <div className="badge gold" style={{ marginBottom: 8 }}>
                <IconTrophy size={14} /> {tr('Лучший подарок группы')}
              </div>
            )}
            <div className="row">
              <Avatar name={it.giver.name} url={it.giver.avatar_url} size={36} />
              <div className="grow small">
                <strong>{it.giver.name}</strong> <BadgeIcons keys={badges.get(it.giver.user_id)} /> {tr('подарил(а)')} <strong>{it.receiver.name}</strong>
                {it.backup && <div className="badge" style={{ marginTop: 4 }}>{tr('Запасной Санта')}</div>}
                {it.detected_item && <div className="muted">{it.detected_item}</div>}
                {it.stars != null && <Stars value={it.stars} label={tr('Оценка получателя')} />}
              </div>
              {it.score != null && <span className="badge">{it.score} / 100</span>}
            </div>
            {it.photo_url && <FeedPhoto path={it.photo_url} alt={it.detected_item ?? tr('Подарок')} />}
            <div className="react" style={{ marginTop: 10 }}>
              {REACTIONS.map(({ key, icon: Icon, label }) => {
                const on = it.my_reactions.includes(key)
                return (
                  <button
                    key={key}
                    className={on ? 'on' : ''}
                    aria-label={tr(label)}
                    aria-pressed={on}
                    onClick={() => run(() => api(`/groups/${groupId}/feed/${it.key}/reactions/${key}`, { method: on ? 'DELETE' : 'POST' }))}
                  >
                    <Icon size={16} /> {it.reactions[key] || ''}
                  </button>
                )
              })}
              {me.data?.id !== it.giver.user_id && (
                <button
                  className={q.data!.my_best === it.key ? 'on' : ''}
                  onClick={() => run(() => api(`/groups/${groupId}/feed/best`, { method: 'PUT', body: { giver_id: it.key } }))}
                >
                  <IconTrophy size={16} /> {q.data!.my_best === it.key ? tr('Ваш голос') : tr('Лучший')} {it.best_votes || ''}
                </button>
              )}
            </div>
          </div>
        )
      })}
      <ErrorText error={error} />
    </>
  )
}

function FeedPhoto({ path, alt }: { path: string; alt: string }) {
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
  return src ? <img className="feed-photo" src={src} alt={alt} /> : null
}

export default function Reveal() {
  const { group: g, refetch } = useGroup()
  const [vote, setVote] = useState<Vote | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [show, setShow] = useState(false)
  const revealed = g.status === 'revealed'
  const badges = useGroupBadges(g.id, revealed)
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
        <TopBar title={tr('Раскрытие')} back={`/g/${g.id}`} />
        <div className="hero">
          <h2>{tr('Раскрыть, кто кому дарил?')}</h2>
          <p>{tr('Имена откроются, если за это проголосует больше половины группы.')}</p>
          {g.reveal_vote_open ? (
            <div className="row">
              <button className="btn primary grow" onClick={() => cast(true)}>{tr('Да, раскрыть')}</button>
              <button className="btn ghost grow" onClick={() => cast(false)}>{tr('Нет')}</button>
            </div>
          ) : (
            <p className="small">{tr('Голосование еще не началось.')}</p>
          )}
        </div>
        {vote && (
          <div className="note">
            {tr('Голоса: за {yes}, против {no}, всего участников {total}.', { yes: vote.yes, no: vote.no, total: vote.total })}
          </div>
        )}
        <ErrorText error={error} />
      </>
    )
  }

  if (pairs.isLoading) return <Spinner />
  const list = pairs.data ?? []
  const n = list.length
  const at = (i: number) => {
    const angle = (i / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2
    return { x: 50 + 40 * Math.cos(angle), y: 50 + 40 * Math.sin(angle) }
  }
  // arrows giver -> receiver: the list comes in gift chains, so most arrows go to the next node
  const arrows = list.flatMap((p, i) => {
    const j = list.findIndex((q) => q.giver.user_id === p.receiver.user_id)
    if (j < 0 || j === i) return []
    const a = at(i)
    const b = at(j)
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    const cut = Math.min(10, len / 3) / len // stop short of the avatars
    const s = { x: a.x + (b.x - a.x) * cut, y: a.y + (b.y - a.y) * cut }
    const e = { x: b.x - (b.x - a.x) * cut, y: b.y - (b.y - a.y) * cut }
    const c = { x: (s.x + e.x) / 2 + (50 - (s.x + e.x) / 2) * 0.35, y: (s.y + e.y) / 2 + (50 - (s.y + e.y) / 2) * 0.35 }
    return [{ i, d: `M${s.x},${s.y} Q${c.x},${c.y} ${e.x},${e.y}` }]
  })
  return (
    <>
      <TopBar title={tr('Кто кому дарил')} back={`/g/${g.id}`} />
      <div className="circle" aria-hidden>
        <svg className="circle-arrows" viewBox="0 0 100 100">
          <defs>
            <marker id="arrow-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10z" fill="currentColor" />
            </marker>
          </defs>
          {arrows.map((ar) => (
            <path key={ar.i} d={ar.d} pathLength={1} markerEnd="url(#arrow-head)"
              style={{ animationDelay: `${n * 0.25 + ar.i * 0.35}s` }} />
          ))}
        </svg>
        {list.map((p, i) => {
          const { x, y } = at(i)
          return (
            <div
              key={i}
              className="node"
              style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.25}s` }}
            >
              <Avatar name={p.giver.name} url={p.giver.avatar_url} size={44} />
              <span className="ellipsis" style={{ maxWidth: 84 }}>{p.giver.name}</span>
              <BadgeIcons keys={badges.get(p.giver.user_id)} />
              {p.backup && <small className="muted">{tr('запасной')}</small>}
            </div>
          )
        })}
      </div>
      {n > 0 && (
        <button className="btn outline block" style={{ marginBottom: 16 }} onClick={() => setShow(true)}>
          <IconPlayerPlay size={18} /> {tr('Раскрыть по одному')}
        </button>
      )}
      {show && <RevealShow pairs={list} onClose={() => setShow(false)} />}
      <YearCard groupId={g.id} />
      <FeedList groupId={g.id} badges={badges} />
      <ErrorText error={pairs.error} />
    </>
  )
}
