import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconStar, IconStarFilled } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { GiftRating, HelpRating, HelpTag, RatingView } from '../../api/types'
import { haptic } from '../../lib/telegram'
import { ErrorText } from '../../components/ui'
import { tr } from '../../lib/i18n'

/** Spec 032 (N18): each side rates the other, and each sees only what is said about them. */

const HELP_TAGS: Record<HelpTag, string> = {
  wishlist: 'Вишлист попал в точку',
  profile: 'Анкета помогла',
  answers: 'Ответил на вопросы',
  hard: 'Было сложно угадать',
}

export function Stars({ value, onChange, label }: { value: number; onChange?: (n: number) => void; label: string }) {
  return (
    <div className="rating-stars" role={onChange ? 'radiogroup' : 'img'} aria-label={onChange ? label : `${label}: ${value} / 5`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const Icon = n <= value ? IconStarFilled : IconStar
        return onChange ? (
          <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={tr('{n} из 5', { n })}
            className={n <= value ? 'on' : ''} onClick={() => onChange(n)}>
            <Icon size={28} />
          </button>
        ) : (
          <Icon key={n} size={18} className={n <= value ? 'on' : ''} />
        )
      })}
    </div>
  )
}

function useRating(groupId: string, rescueId?: string) {
  const qs = rescueId ? `?rescue_id=${encodeURIComponent(rescueId)}` : ''
  return useQuery({
    queryKey: ['rating', groupId, rescueId ?? ''],
    queryFn: () => api<RatingView>(`/groups/${groupId}/rating${qs}`),
  })
}

/** The receiver: stars and thanks for the gift; below, the Santa's anonymous note about the hints. */
export function GiftRatingCard({ groupId }: { groupId: string }) {
  const qc = useQueryClient()
  const q = useRating(groupId)
  const side = q.data?.as_receiver
  const [stars, setStars] = useState<number | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [show, setShow] = useState<boolean | null>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<unknown>(null)
  if (!side || (!side.can_rate && !side.mine && !side.about_me)) return null
  const cur = { stars: stars ?? side.mine?.stars ?? 0, text: text ?? side.mine?.text ?? '', show: show ?? side.mine?.show_in_feed ?? false }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      await api<GiftRating>(`/groups/${groupId}/rating/gift`, {
        method: 'PUT',
        body: { stars: cur.stars, text: cur.text.trim() || null, show_in_feed: cur.show },
      })
      haptic('success')
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
      qc.invalidateQueries({ queryKey: ['rating', groupId] })
      qc.invalidateQueries({ queryKey: ['achievements'] })
    } catch (err) {
      setError(err)
    }
  }

  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>{tr('Оцените подарок')}</h3>
      {side.can_rate ? (
        <form className="stack" onSubmit={save}>
          <p className="small muted" style={{ margin: 0 }}>{tr('Оценку увидит только ваш Санта. Он не узнает, когда вы ее поставили.')}</p>
          <Stars value={cur.stars} onChange={setStars} label={tr('Оценка подарка')} />
          <textarea className="textarea" maxLength={300} placeholder={tr('Пара слов спасибо (необязательно)')}
            value={cur.text} onChange={(e) => setText(e.target.value)} />
          <label className="row small">
            <input type="checkbox" checked={cur.show} onChange={(e) => setShow(e.target.checked)} />
            {tr('Показать звезды в ленте после раскрытия')}
          </label>
          <button className="btn primary block" disabled={cur.stars === 0}>
            {saved ? tr('Сохранено') : side.mine ? tr('Изменить оценку') : tr('Отправить оценку')}
          </button>
        </form>
      ) : (
        side.mine && <Stars value={side.mine.stars} label={tr('Ваша оценка')} />
      )}
      {side.about_me && (
        <div className="note ok stack" style={{ margin: 0, gap: 6 }}>
          <strong>{tr('Ваш Санта поблагодарил вас за подсказки')}</strong>
          <Stars value={side.about_me.stars} label={tr('Оценка подсказок')} />
          {side.about_me.tags.length > 0 && (
            <div className="chips">{side.about_me.tags.map((t) => <span key={t} className="chip on">{tr(HELP_TAGS[t])}</span>)}</div>
          )}
        </div>
      )}
      <ErrorText error={error} />
    </div>
  )
}

/** The Santa (or a backup for a rescued pair): the receiver's stars and thanks; then rate their hints. */
export function HelpRatingCard({ groupId, rescueId }: { groupId: string; rescueId?: string }) {
  const qc = useQueryClient()
  const q = useRating(groupId, rescueId)
  const side = q.data?.as_santa
  const [stars, setStars] = useState<number | null>(null)
  const [tags, setTags] = useState<HelpTag[] | null>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<unknown>(null)
  if (!side || (!side.can_rate && !side.about_me)) return null
  const cur = { stars: stars ?? side.mine?.stars ?? 0, tags: tags ?? side.mine?.tags ?? [] }
  const toggle = (t: HelpTag) => {
    const next = cur.tags.includes(t) ? cur.tags.filter((x) => x !== t) : [...cur.tags, t]
    if (next.length <= 3) setTags(next)
  }

  const save = async () => {
    setError(null)
    try {
      const qs = rescueId ? `?rescue_id=${encodeURIComponent(rescueId)}` : ''
      await api<HelpRating>(`/groups/${groupId}/rating/help${qs}`, { method: 'PUT', body: { stars: cur.stars, tags: cur.tags } })
      haptic('success')
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
      qc.invalidateQueries({ queryKey: ['rating', groupId] })
    } catch (err) {
      setError(err)
    }
  }

  return (
    <div className="card stack">
      {side.about_me ? (
        <div className="note ok stack" style={{ margin: 0, gap: 6 }}>
          <strong>{tr('{name} оценил(а) ваш подарок', { name: side.receiver_name })}</strong>
          <Stars value={side.about_me.stars} label={tr('Оценка подарка')} />
          {side.about_me.text && <div>"{side.about_me.text}"</div>}
        </div>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>{tr('{name} еще не оценил(а) подарок.', { name: side.receiver_name })}</p>
      )}
      {side.can_rate && (
        <>
          <h3 style={{ margin: 0 }}>{tr('Насколько помогли подсказки')}</h3>
          <p className="small muted" style={{ margin: 0 }}>{tr('Только звезды и готовые метки: так вы себя не выдадите. Подопечный увидит их в день вручения.')}</p>
          <Stars value={cur.stars} onChange={setStars} label={tr('Оценка подсказок')} />
          <div className="chips">
            {(Object.keys(HELP_TAGS) as HelpTag[]).map((t) => (
              <button key={t} type="button" className={`chip${cur.tags.includes(t) ? ' on' : ''}`} aria-pressed={cur.tags.includes(t)} onClick={() => toggle(t)}>
                {tr(HELP_TAGS[t])}
              </button>
            ))}
          </div>
          <button className="btn pine block" disabled={cur.stars === 0} onClick={save}>
            {saved ? tr('Сохранено') : side.mine ? tr('Изменить оценку') : tr('Отправить оценку')}
          </button>
        </>
      )}
      <ErrorText error={error} />
    </div>
  )
}
