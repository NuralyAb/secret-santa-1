import { Suspense } from 'react'
import { NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { IconCamera, IconGift, IconHome, IconListCheck, IconMessageCircle } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { GroupDetail } from '../../api/types'
import { ErrorText, Spinner, TopBar } from '../../components/ui'
import { tr } from '../../lib/i18n'

export type GroupCtx = { group: GroupDetail; refetch: () => void }

export function useGroup(): GroupCtx {
  return useOutletContext<GroupCtx>()
}

export default function GroupLayout() {
  const { id = '' } = useParams()
  const q = useQuery({
    queryKey: ['group', id],
    queryFn: () => api<GroupDetail>(`/groups/${id}`),
    refetchInterval: (query) => (query.state.data?.status === 'open' ? 15_000 : false),
  })
  if (q.isLoading) return <Spinner />
  if (q.error || !q.data)
    return (
      <>
        <TopBar title={tr('Группа')} back="/" />
        <ErrorText error={q.error} />
      </>
    )
  const g = q.data
  const drawn = g.status !== 'open' && !g.my_sitting_out
  const tabs = [
    { to: `/g/${id}`, label: tr('Группа'), icon: IconHome, end: true },
    { to: `/g/${id}/wishlist`, label: tr('Вишлист'), icon: IconListCheck },
    ...(drawn
      ? [
          { to: `/g/${id}/recipient`, label: tr('Подопечный'), icon: IconGift },
          { to: `/g/${id}/score`, label: tr('Оценка'), icon: IconCamera },
          { to: `/g/${id}/chat/santa`, label: tr('Санта'), icon: IconMessageCircle },
        ]
      : []),
  ]
  return (
    <div style={{ paddingBottom: 72 }}>
      <Suspense fallback={<Spinner />}>
        <Outlet context={{ group: g, refetch: () => q.refetch() } satisfies GroupCtx} />
      </Suspense>
      <nav className="tabs" aria-label={tr('Разделы группы')}>
        <div className="tabs-inner">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
              <t.icon size={22} />
              {t.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
