import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IconAward,
  IconClockCheck,
  IconConfetti,
  IconHeartHandshake,
  IconLifebuoy,
  IconListCheck,
  IconMedal,
  IconMessageQuestion,
  IconShieldCheck,
  IconSparkles,
  IconTarget,
  IconTrophy,
} from '@tabler/icons-react'
import type { Icon } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { BadgeKey, MemberBadges, MyAchievements } from '../../api/types'
import { Bar } from '../../components/ui'
import { tr } from '../../lib/i18n'

/** Spec 031 (N17): how each badge looks and how to earn it. */
const BADGE: Record<BadgeKey, { icon: Icon; title: string; how: string }> = {
  quiz: { icon: IconSparkles, title: 'Знаю себя', how: 'Пройдите анкету' },
  early_wishlist: { icon: IconListCheck, title: 'Ранняя пташка', how: 'Добавьте 3 желания в вишлист до жеребьевки' },
  curious: { icon: IconMessageQuestion, title: 'Любопытный Санта', how: 'Задайте подопечному 3 быстрых вопроса' },
  on_time: { icon: IconClockCheck, title: 'Вовремя', how: 'Купите подарок за 3 дня до вручения или раньше' },
  backup_ready: { icon: IconShieldCheck, title: 'Подстраховка', how: 'Будьте готовы стать запасным Сантой до дня вручения' },
  rescuer: { icon: IconLifebuoy, title: 'Спасатель', how: 'Подарите подарок вместо Санты, который не успел' },
  bullseye: { icon: IconTarget, title: 'В яблочко', how: 'Оценка подарка "в яблочко" или 5 звезд от получателя' },
  best_gift: { icon: IconTrophy, title: 'Лучший подарок', how: 'Победите в голосовании за лучший подарок' },
  thankful: { icon: IconHeartHandshake, title: 'Благодарный', how: 'Оцените подарок своего Санты' },
  organizer: { icon: IconConfetti, title: 'Хозяин праздника', how: 'Доведите свою группу до дня вручения' },
  veteran: { icon: IconAward, title: 'Ветеран', how: 'Сыграйте 3 года' },
}

const useMine = () => useQuery({ queryKey: ['achievements'], queryFn: () => api<MyAchievements>('/me/achievements') })

/** Profile: level, points and every badge; the ones not earned yet are grey with a hint. */
export function Achievements() {
  const qc = useQueryClient()
  const q = useMine()
  const hasNew = (q.data?.new.length ?? 0) > 0
  useEffect(() => {
    if (!hasNew) return
    api('/me/achievements/seen', { method: 'POST' }).then(() => qc.invalidateQueries({ queryKey: ['achievements'] }), () => undefined)
  }, [hasNew, qc])
  if (!q.data) return null
  const d = q.data
  const fresh = new Set(d.new)
  return (
    <>
      <div className="section-title">{tr('Достижения')}</div>
      <div className="card stack">
        <div className="row between">
          <div className="row" style={{ gap: 8 }}>
            <IconMedal className="accent" />
            <strong>{tr(d.level)}</strong>
          </div>
          <span className="small muted">{tr('{n} очков', { n: d.points })}</span>
        </div>
        {d.to_next != null && (
          <>
            <Bar value={d.points} total={d.points + d.to_next} />
            <div className="small muted">{tr('До следующего уровня: {n} очков', { n: d.to_next })}</div>
          </>
        )}
        <div className="badges" role="list">
          {d.badges.map((b) => {
            const meta = BADGE[b.key]
            const on = b.count > 0
            return (
              <div key={b.key} role="listitem" className={`badge-tile${on ? ' on' : ''}${fresh.has(b.key) ? ' fresh' : ''}`}
                aria-label={`${tr(meta.title)}: ${on ? tr('получен') : tr(meta.how)}`}>
                <meta.icon size={26} />
                <strong>{tr(meta.title)}{b.count > 1 ? ` x${b.count}` : ''}</strong>
                <span>{on ? `+${b.points * b.count}` : tr(meta.how)}</span>
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

/** Home: one line about badges earned since the profile was last opened. */
export function NewBadges() {
  const q = useMine()
  const keys = q.data?.new ?? []
  if (keys.length === 0) return null
  const meta = BADGE[keys[keys.length - 1]]
  return (
    <Link className="card row new-badge" to="/profile">
      <meta.icon size={28} className="accent" />
      <div className="grow">
        <strong>{keys.length > 1 ? tr('Новые значки: {n}', { n: keys.length }) : tr('Новый значок')}</strong>
        <div className="small muted">{tr(meta.title)}</div>
      </div>
    </Link>
  )
}

/** Reveal: up to three badges under a member's name (only after the reveal, spec 031). */
export function useGroupBadges(groupId: string, enabled: boolean) {
  const q = useQuery({
    queryKey: ['group-badges', groupId],
    queryFn: () => api<MemberBadges[]>(`/groups/${groupId}/achievements`),
    enabled,
  })
  return new Map((q.data ?? []).map((m) => [m.user_id, m.keys]))
}

export function BadgeIcons({ keys }: { keys: BadgeKey[] | undefined }) {
  if (!keys?.length) return null
  return (
    <span className="badge-icons">
      {keys.slice(0, 3).map((k) => {
        const meta = BADGE[k]
        return <meta.icon key={k} size={14} aria-label={tr(meta.title)} role="img" />
      })}
    </span>
  )
}
