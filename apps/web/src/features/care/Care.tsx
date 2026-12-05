import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconExternalLink, IconLifebuoy } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { GroupDetail, LeavePreview, RescueCard } from '../../api/types'
import { budget, dateTime, money } from '../../lib/format'
import { haptic } from '../../lib/telegram'
import { tr } from '../../lib/i18n'
import { Avatar, ErrorText } from '../../components/ui'
import { HelpRatingCard } from '../rating/Rating'
import { ProfileCard } from '../profile/ProfileCard'

/** Specs 028 (N14 backup Santa), 029 (N15 leave after the draw), 030 (N16 sit out). */

function useAct(groupId: string, after?: () => void) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      haptic('success')
      qc.invalidateQueries({ queryKey: ['group', groupId] })
      qc.invalidateQueries({ queryKey: ['groups'] })
      after?.()
      return true
    } catch (e) {
      haptic('error')
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

/** N16: the screen of a member who skips this year. */
export function SitOutCard({ g }: { g: GroupDetail }) {
  const { busy, error, run } = useAct(g.id)
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>{tr('Вы пропускаете этот год')}</h3>
      {g.status === 'open' ? (
        <>
          <p className="small muted" style={{ margin: 0 }}>
            {tr('Можно вернуться до жеребьевки {date}.', { date: dateTime(g.draw_at) })}
          </p>
          <button
            className="btn primary block"
            disabled={busy}
            onClick={() => run(() => api(`/groups/${g.id}/sit-out`, { method: 'PUT', body: { on: false } }))}
          >
            {tr('Вернуться в игру')}
          </button>
        </>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          {tr('Вы остаетесь в группе и увидите раскрытие и ленту подарков. До следующего года!')}
        </p>
      )}
      <ErrorText error={error} />
    </div>
  )
}

/** N16 before the draw, N14 any time the game runs: two quiet switches for a playing member. */
export function PlayOptions({ g }: { g: GroupDetail }) {
  const { busy, error, run } = useAct(g.id)
  // the box flips at once; it falls back to the server value if the request fails
  const [wanted, setWanted] = useState<boolean | null>(null)
  if (g.status === 'revealed') return null
  const setBackup = async (on: boolean) => {
    setWanted(on)
    if (!(await run(() => api(`/groups/${g.id}/backup`, { method: 'PUT', body: { on } })))) setWanted(null)
  }
  return (
    <div className="card stack">
      <label className="row small" style={{ alignItems: 'flex-start' }}>
        <input type="checkbox" checked={wanted ?? g.my_backup_ready} disabled={busy} onChange={(e) => setBackup(e.target.checked)} />
        <span>
          <strong>{tr('Готов быть запасным Сантой')}</strong>
          <span className="muted" style={{ display: 'block' }}>
            {tr('Если чей-то Санта не успеет, вас попросят подарить вместо него. Вы не узнаете, кто не успел.')}
          </span>
        </span>
      </label>
      {g.status === 'open' && !g.is_organizer && (
        <button
          className="btn ghost block"
          disabled={busy}
          onClick={() => {
            if (confirm(tr('Пропустить этот год? Вы останетесь в группе, но не попадете в жеребьевку. Вернуться можно до жеребьевки.')))
              run(() => api(`/groups/${g.id}/sit-out`, { method: 'PUT', body: { on: true } }))
          }}
        >
          {tr('В этом году пропускаю')}
        </button>
      )}
      <ErrorText error={error} />
    </div>
  )
}

/** N14: pairs this member saves as a backup Santa. Only the receiver, never the previous Santa. */
export function MyRescues({ groupId }: { groupId: string }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['rescues', groupId], queryFn: () => api<RescueCard[]>(`/groups/${groupId}/my-rescues`) })
  const [error, setError] = useState<unknown>(null)
  if (!q.data || q.data.length === 0) return null

  const toggle = async (r: RescueCard, what: 'bought' | 'wrapped', on: boolean) => {
    setError(null)
    try {
      await api(`/groups/${groupId}/status/${what}?rescue_id=${encodeURIComponent(r.rescue_id)}`, { method: on ? 'DELETE' : 'POST' })
      haptic('success')
      qc.invalidateQueries({ queryKey: ['rescues', groupId] })
    } catch (e) {
      setError(e)
    }
  }

  return (
    <>
      <div className="section-title row" style={{ gap: 6 }}>
        <IconLifebuoy size={18} /> {tr('Вы спасаете')}
      </div>
      {q.data.map((r) => (
        <div className="card stack" key={r.rescue_id}>
          <div className="row" style={{ gap: 12 }}>
            <Avatar name={r.name} url={r.avatar_url} size={44} />
            <div className="grow">
              <strong>{r.name}</strong>
              <div className="small muted">{tr('Бюджет:')} {budget(r.budget_min, r.budget_max, r.currency)}</div>
            </div>
            <span className="badge gold">{tr('Запасной Санта')}</span>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {tr('Этот участник ждет подарок. Спасибо, что выручаете группу.')}
          </p>
          {r.wishlist.items.length > 0 && (
            <div className="list">
              {r.wishlist.items.map((it) => (
                <div className="list-item small" key={it.id}>
                  <span className="grow">{it.title}</span>
                  {it.price != null && <span className="muted">{money(it.price, r.currency)}</span>}
                  {it.url && (
                    <a href={it.url} target="_blank" rel="noreferrer" aria-label={tr('Открыть ссылку')}>
                      <IconExternalLink size={16} />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
          {r.wishlist.do_not_give && <div className="small"><strong>{tr('Не дарить:')}</strong> {r.wishlist.do_not_give}</div>}
          {r.gift_profile && <ProfileCard card={r.gift_profile} title={tr('Подсказка из анкеты')} />}
          <div className="row">
            <button className={`btn grow ${r.bought ? 'ghost' : 'primary'}`} onClick={() => toggle(r, 'bought', r.bought)}>
              {r.bought ? tr('Куплен. Отменить') : tr('Я купил подарок')}
            </button>
            <button className={`btn grow ${r.wrapped ? 'ghost' : 'pine'}`} disabled={!r.bought} onClick={() => toggle(r, 'wrapped', r.wrapped)}>
              {r.wrapped ? tr('Упакован. Отменить') : tr('Упаковал')}
            </button>
          </div>
          <HelpRatingCard groupId={groupId} rescueId={r.rescue_id} />
        </div>
      ))}
      <ErrorText error={error} />
    </>
  )
}

/** N15: leaving after the draw mends the pairs; the confirmation warns when a guess is possible. */
export function LeaveButton({ g }: { g: GroupDetail }) {
  const navigate = useNavigate()
  const { busy, error, run } = useAct(g.id)
  const [note, setNote] = useState<string | null>(null)
  if (g.is_organizer || g.status === 'revealed') return null

  const leave = async () => {
    setNote(null)
    let text = tr('Выйти из группы? Ваш вишлист в ней удалится.')
    if (g.status === 'drawn' && !g.my_sitting_out) {
      let p: LeavePreview
      try {
        p = await api<LeavePreview>(`/groups/${g.id}/leave-preview`)
      } catch (e) {
        run(() => Promise.reject(e))
        return
      }
      if (!p.allowed) {
        setNote(p.reason ?? tr('Сейчас выйти нельзя.'))
        return
      }
      text = tr('Ваш Санта получит нового получателя. Ваш получатель тоже получит подарок.')
      if (p.may_be_guessed) text += ' ' + tr('В небольшой группе один участник может догадаться, кому вы дарили.')
      text += ' ' + tr('Выйти из группы?')
    }
    if (!confirm(text)) return
    run(async () => {
      await api(`/groups/${g.id}/leave`, { method: 'POST' })
      navigate('/', { replace: true })
    })
  }

  return (
    <>
      <button className="btn ghost block" disabled={busy} onClick={leave} style={{ marginBottom: 12 }}>
        {tr('Выйти из группы')}
      </button>
      {note && <div className="note bad">{note}</div>}
      <ErrorText error={error} />
    </>
  )
}
