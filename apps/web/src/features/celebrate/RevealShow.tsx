import { useEffect, useState } from 'react'
import { IconArrowRight, IconX } from '@tabler/icons-react'
import type { RevealPair } from '../../api/types'
import { haptic } from '../../lib/telegram'
import { Avatar } from '../../components/ui'
import { tr } from '../../lib/i18n'
import { Confetti } from './Confetti'

/** Spec R1, for the party: one pair at a time on a full screen, the receiver first, then a tap shows their Santa. */
export function RevealShow({ pairs, onClose }: { pairs: RevealPair[]; onClose: () => void }) {
  const [i, setI] = useState(0)
  const [shown, setShown] = useState(false)
  const p = pairs[i]
  const last = i === pairs.length - 1

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const next = () => {
    if (!shown) {
      setShown(true)
      haptic('success')
    } else if (last) {
      onClose()
    } else {
      setI(i + 1)
      setShown(false)
    }
  }

  return (
    <div className="reveal-show" role="dialog" aria-modal="true" aria-label={tr('Раскрытие по одному')}>
      <div className="row between">
        <span className="small">{i + 1} / {pairs.length}</span>
        <button className="icon-btn on-dark" aria-label={tr('Закрыть')} onClick={onClose}><IconX /></button>
      </div>
      <div className="reveal-show-stage" key={i}>
        <Avatar name={p.receiver.name} url={p.receiver.avatar_url} size={72} />
        <h2>{tr('{name} получил(а) подарок от...', { name: p.receiver.name })}</h2>
        <div className={`reveal-show-card${shown ? ' on' : ''}`}>
          <div className="face front" aria-hidden={shown}>?</div>
          <div className="face back" aria-hidden={!shown}>
            <Avatar name={p.giver.name} url={p.giver.avatar_url} size={72} />
            <strong>{p.giver.name}</strong>
            {p.backup && <small>{tr('запасной Санта')}</small>}
          </div>
        </div>
        {shown && <Confetti count={28} />}
      </div>
      <button className="btn gold block" onClick={next}>
        {!shown ? tr('Показать Санту') : last ? tr('Готово') : <>{tr('Дальше')} <IconArrowRight size={18} /></>}
      </button>
    </div>
  )
}
