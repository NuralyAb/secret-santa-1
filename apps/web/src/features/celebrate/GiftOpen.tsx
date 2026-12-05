import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../../api/client'
import type { Recipient } from '../../api/types'
import { haptic } from '../../lib/telegram'
import { Avatar } from '../../components/ui'
import { tr } from '../../lib/i18n'
import { Confetti } from './Confetti'

const KEY = (groupId: string, userId: string) => `sm_opened_${groupId}_${userId}`

function wasOpened(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function markOpened(key: string) {
  try {
    localStorage.setItem(key, '1')
  } catch {
    /* private mode: the card shows again next time, nothing breaks */
  }
}

function Box({ stage }: { stage: 'closed' | 'opening' | 'open' }) {
  return (
    <svg className={`gift-open-svg ${stage}`} viewBox="0 0 160 150" aria-hidden="true">
      <ellipse cx="80" cy="138" rx="46" ry="6" fill="rgb(0 0 0 / 0.18)" />
      <g className="box">
        <rect x="38" y="70" width="84" height="64" rx="7" fill="#C93B66" />
        <rect x="72" y="70" width="16" height="64" fill="#F0C674" />
        <rect x="38" y="70" width="84" height="7" fill="rgb(0 0 0 / 0.12)" />
      </g>
      <g className="lid">
        <rect x="32" y="52" width="96" height="21" rx="6" fill="#E8628A" />
        <rect x="71" y="52" width="18" height="21" fill="#F6D58E" />
        <path d="M80,52 C62,26 44,34 52,48 C56,54 70,54 80,52Z" fill="#F0C674" />
        <path d="M80,52 C98,26 116,34 108,48 C104,54 90,54 80,52Z" fill="#E2B04F" />
        <circle cx="80" cy="51" r="6" fill="#F6D58E" />
      </g>
    </svg>
  )
}

/**
 * After the draw: the Santa opens a gift box to see whom they give to. Shown once per group on this device.
 * The pair is fetched only on tap (the same request as the recipient screen), so nothing leaks before that.
 */
export function GiftOpen({ groupId, userId }: { groupId: string; userId: string }) {
  const qc = useQueryClient()
  const key = KEY(groupId, userId)
  const [stage, setStage] = useState<'closed' | 'opening' | 'open' | 'gone'>(() => (wasOpened(key) ? 'gone' : 'closed'))
  const [who, setWho] = useState<Recipient | null>(null)

  if (stage === 'gone') return null

  const open = async () => {
    if (stage !== 'closed') return
    setStage('opening')
    const shake = new Promise((ok) => setTimeout(ok, 700))
    try {
      const [r] = await Promise.all([
        qc.fetchQuery({ queryKey: ['recipient', groupId], queryFn: () => api<Recipient>(`/groups/${groupId}/my-recipient`) }),
        shake,
      ])
      setWho(r)
      setStage('open')
      haptic('success')
    } catch {
      setStage('gone') // rescued, left, no pair: the status card already explains it
    }
    markOpened(key)
  }

  return (
    <div className={`card gift-open ${stage}`}>
      {stage === 'open' && who ? (
        <>
          <Confetti />
          <Box stage="open" />
          <div className="gift-open-name">
            <Avatar name={who.name} url={who.avatar_url} size={64} />
            <span className="small muted">{tr('Вы Тайный Санта для')}</span>
            <h2 style={{ margin: 0 }}>{who.name}</h2>
          </div>
          <div className="row">
            <Link className="btn primary grow" to="recipient">{tr('Посмотреть вишлист')}</Link>
            <button className="btn ghost" onClick={() => setStage('gone')}>{tr('Готово')}</button>
          </div>
        </>
      ) : (
        <>
          {/* the box itself is a big tap target; the button below is the accessible one */}
          <div className="gift-open-tap" onClick={open} aria-hidden>
            <Box stage={stage} />
          </div>
          <h3 style={{ margin: 0 }}>{tr('Жеребьевка прошла!')}</h3>
          <p className="small muted" style={{ margin: 0 }}>{tr('Откройте подарок, чтобы узнать, кому вы дарите. Никто, кроме вас, этого не увидит.')}</p>
          <button className="btn primary block" onClick={open} disabled={stage !== 'closed'}>
            {stage === 'opening' ? tr('Открываем...') : tr('Открыть подарок')}
          </button>
        </>
      )}
    </div>
  )
}
