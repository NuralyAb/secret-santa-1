import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconAlertTriangle, IconCamera, IconX } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { GiftScore } from '../../api/types'
import { budget, dateTime, money } from '../../lib/format'
import { haptic } from '../../lib/telegram'
import { ErrorText, TopBar } from '../../components/ui'
import { useGroup } from './GroupLayout'
import { tr } from '../../lib/i18n'

const CRITERION: Record<string, string> = {
  wishlist: 'Совпадение с вишлистом',
  profile: 'Совпадение с профилем',
  budget: 'Бюджет группы',
  no_taboo: 'Нет запретов',
  size_practicality: 'Размер и практичность',
  presentation: 'Упаковка и подача',
}
const LEVEL_COLOR: Record<string, string> = {
  bullseye: '#2e7d5b',
  good: '#5f8f78',
  risky: 'var(--gold)',
  replace: 'var(--bad)',
}

function ScoreView({ s, currency }: { s: GiftScore; currency: string }) {
  return (
    <div className="card festive">
      <div className="score-ring" style={{ '--v': s.score, '--c': LEVEL_COLOR[s.level] } as React.CSSProperties}>
        <div>{s.score}</div>
      </div>
      <h3 className="center" style={{ margin: 0 }}>{tr(s.level_label)}</h3>
      <p className="center muted small" style={{ marginTop: 4 }}>
        {tr('Модель видит:')} {s.detected_item}
        {s.price_used != null && (
          <>
            {' '}
            · {money(s.price_used, currency)} {s.price_source === 'estimate' ? tr('(оценка)') : ''}
          </>
        )}
      </p>
      {s.warnings.map((w) => (
        <div className="note bad row" key={w} style={{ marginBottom: 8 }}>
          <IconAlertTriangle size={18} /> {w}
        </div>
      ))}
      <div className="section-title">{tr('Почему такой балл')}</div>
      <div className="stack">
        {s.criteria.map((c) => (
          <div key={c.key}>
            <div className="row between small">
              <strong>{tr(CRITERION[c.key] ?? c.key)}</strong>
              <span>{Math.round(c.points)} / {c.weight}</span>
            </div>
            <div className="progress" style={{ margin: '6px 0' }}>
              <div style={{ width: `${(c.points / c.weight) * 100}%` }} />
            </div>
            <div className="small muted">{c.explanation}</div>
          </div>
        ))}
      </div>
      {s.risks.length > 0 && (
        <>
          <div className="section-title">{tr('Риски')}</div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{s.risks.map((r) => <li key={r}>{r}</li>)}</ul>
        </>
      )}
      {s.tips.length > 0 && (
        <>
          <div className="section-title">{tr('Как улучшить')}</div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{s.tips.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
    </div>
  )
}

/** Spec 013: photo of the gift, score 0..100 with full explanation. */
export default function Score() {
  const { group: g } = useGroup()
  const qc = useQueryClient()
  const history = useQuery({ queryKey: ['scores', g.id], queryFn: () => api<GiftScore[]>(`/groups/${g.id}/gift-scores`) })
  const [files, setFiles] = useState<File[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const [price, setPrice] = useState('')
  const [keep, setKeep] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [result, setResult] = useState<GiftScore | null>(null)

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f))
    setPreviews(urls)
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [files])

  const pick = (list: FileList | null) => {
    if (!list) return
    setFiles((f) => [...f, ...Array.from(list)].slice(0, 3))
  }

  const submit = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const form = new FormData()
      files.forEach((f) => form.append('photos', f))
      if (price) form.append('price', price)
      form.append('keep_for_reveal', String(keep))
      const s = await api<GiftScore>(`/groups/${g.id}/gift-score`, { form, method: 'POST' })
      setResult(s)
      setFiles([])
      haptic(s.score >= 60 ? 'success' : 'warning')
      qc.invalidateQueries({ queryKey: ['scores', g.id] })
    } catch (e) {
      haptic('error')
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  const past = (history.data ?? []).filter((s) => s.id !== result?.id)

  return (
    <>
      <TopBar title={tr('Оценка подарка')} back={`/g/${g.id}/recipient`} />
      <p className="muted small" style={{ marginTop: 0 }}>
        {tr('Сфотографируйте подарок, модель сравнит его с вишлистом, профилем подопечного и бюджетом группы ({budget}).', { budget: budget(g.budget_min, g.budget_max, g.currency) })}
      </p>

      <div className="card stack">
        {previews.length > 0 && (
          <div className="thumbs">
            {previews.map((src, i) => (
              <div key={src} style={{ position: 'relative' }}>
                <img src={src} alt={tr('Фото {n}', { n: i + 1 })} style={{ width: '100%' }} />
                <button
                  className="icon-btn"
                  style={{ position: 'absolute', top: 4, right: 4, background: '#fff' }}
                  aria-label={tr('Убрать фото')}
                  onClick={() => setFiles((f) => f.filter((_, j) => j !== i))}
                >
                  <IconX size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
        {files.length < 3 && (
          <label className="drop">
            <IconCamera size={32} />
            <span>{files.length ? tr('Добавить еще фото') : tr('Сфотографировать или выбрать до 3 фото')}</span>
            <input type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => pick(e.target.files)} />
          </label>
        )}
        <input
          className="input"
          type="number"
          min={0}
          inputMode="numeric"
          placeholder={tr('Цена, {cur} (если не указать, модель оценит сама)', { cur: g.currency })}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
        <label className="row small">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          {tr('Показать это фото на раскрытии Сант')}
        </label>
        <button className="btn primary block" disabled={busy || files.length === 0} onClick={submit}>
          {busy ? tr('Модель смотрит на подарок...') : tr('Оценить')}
        </button>
        <ErrorText error={error} />
      </div>

      {result && <ScoreView s={result} currency={g.currency} />}

      {past.length > 0 && (
        <>
          <div className="section-title">{tr('Прошлые оценки')}</div>
          {past.map((s) => (
            <details className="card" key={s.id}>
              <summary className="row between" style={{ cursor: 'pointer' }}>
                <span className="ellipsis">{s.detected_item}</span>
                <span className="badge" style={{ color: LEVEL_COLOR[s.level] }}>{s.score}</span>
              </summary>
              <div className="small muted" style={{ margin: '8px 0' }}>{dateTime(s.created_at)}</div>
              <ScoreView s={s} currency={g.currency} />
            </details>
          ))}
        </>
      )}
    </>
  )
}
