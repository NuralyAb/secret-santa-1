import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { IconBell, IconBulb } from '@tabler/icons-react'
import { api } from '../lib/api'
import type { Insights as I } from '../lib/api'
import { haptic } from '../lib/telegram'
import { tr } from '../lib/i18n'

function hintText(h: { kind: string; count: number; text: string }): string {
  switch (h.kind) {
    case 'bought':
      return tr('{n} еще не купили подарок', { n: h.count })
    case 'wishlist':
      return tr('У {n} участников пустой вишлист', { n: h.count })
    case 'profile':
      return tr('{n} участников не прошли анкету', { n: h.count })
    case 'families':
      return tr('Укажите семьи, чтобы супруги не дарили друг другу')
    case 'members':
      return tr('Пригласите еще {n}, чтобы провести жеребьевку', { n: h.count })
    default:
      return h.text
  }
}

/** Spec 020 (N6): what the organizer should do next, one tap to remind. */
export function Insights({ groupId }: { groupId: string }) {
  const q = useQuery({ queryKey: ['insights', groupId], queryFn: () => api<I>(`/groups/${groupId}/insights`) })
  const [sent, setSent] = useState<Record<string, number>>({})
  if (!q.data || q.data.hints.length === 0) return null

  const nudge = async (kind: string) => {
    const r = await api<{ sent: number }>(`/groups/${groupId}/nudge`, { body: { kind } })
    haptic('success')
    setSent((s) => ({ ...s, [kind]: r.sent }))
  }

  return (
    <div className="card stack">
      <div className="row">
        <IconBulb className="accent" />
        <h3 style={{ margin: 0 }}>{tr('Подсказки организатору')}</h3>
      </div>
      {q.data.hints.map((h) => (
        <div key={h.kind} className="row between" style={{ alignItems: 'flex-start' }}>
          <div className="grow">
            <div>{hintText(h)}</div>
            {h.kind === 'wishlist' && (
              <div className="small muted">{q.data!.no_wishlist.map((p) => p.name).join(', ')}</div>
            )}
            {h.kind === 'profile' && (
              <div className="small muted">{q.data!.no_profile.map((p) => p.name).join(', ')}</div>
            )}
          </div>
          {h.action === 'settings' ? (
            <Link className="btn ghost sm" to="settings">{tr('Открыть')}</Link>
          ) : h.action && h.action !== 'invite' ? (
            sent[h.action] !== undefined ? (
              <span className="small muted">{sent[h.action] ? tr('Отправлено: {n}', { n: sent[h.action] }) : tr('Уже напоминали сегодня')}</span>
            ) : (
              <button className="btn ghost sm" onClick={() => nudge(h.action!)}>
                <IconBell size={16} /> {tr('Напомнить')}
              </button>
            )
          ) : null}
        </div>
      ))}
    </div>
  )
}
