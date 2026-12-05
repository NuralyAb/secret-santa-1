import { useQuery } from '@tanstack/react-query'
import { IconCircleCheckFilled, IconCircleDashed, IconPoint } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { Checklist as CL } from '../../api/types'
import { tr } from '../../lib/i18n'

const STEP_TEXT: Record<string, string> = {
  wishlist: 'Посмотреть вишлист и подсказку',
  idea: 'Выбрать идею подарка',
  score: 'Проверить подарок по фото',
  bought: 'Купить подарок',
  wrapped: 'Упаковать',
  handed: 'Вручить',
}

/** Spec 018 (N4): steps to the gift day with a countdown. */
export function Checklist({ groupId }: { groupId: string }) {
  const q = useQuery({ queryKey: ['checklist', groupId], queryFn: () => api<CL>(`/groups/${groupId}/checklist`) })
  if (!q.data) return null
  const done = q.data.steps.filter((s) => s.done).length
  return (
    <div className="card">
      <div className="row between">
        <h3 style={{ margin: 0 }}>{tr('План Санты')}</h3>
        <span className="badge red">{tr('{n} дн. до вручения', { n: q.data.days_left })}</span>
      </div>
      <div className="small muted" style={{ margin: '6px 0 10px' }}>{tr('Готово {n} из {total}', { n: done, total: q.data.steps.length })}</div>
      <div className="steps">
        {q.data.steps.map((s) => (
          <div key={s.key} className={`step${s.done ? ' done' : ''}${s.current ? ' current' : ''}`}>
            {s.done ? <IconCircleCheckFilled size={22} /> : s.current ? <IconPoint size={22} /> : <IconCircleDashed size={22} />}
            <span>{tr(STEP_TEXT[s.key] ?? s.key)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
