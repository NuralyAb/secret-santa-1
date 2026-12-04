import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconBuildingSkyscraper, IconHome, IconUsers } from '@tabler/icons-react'
import { api } from '../lib/api'
import type { GroupDetail, GroupTemplate } from '../lib/api'
import { toLocalInput } from '../lib/format'
import { ErrorText, Field, TopBar } from '../components/ui'

const PRESETS = [
  [3000, 5000],
  [5000, 10000],
  [10000, 20000],
]

export default function NewGroup() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const inDays = (d: number, h = 19) => {
    const x = new Date()
    x.setDate(x.getDate() + d)
    x.setHours(h, 0, 0, 0)
    return toLocalInput(x)
  }
  const [title, setTitle] = useState('')
  const [min, setMin] = useState(5000)
  const [max, setMax] = useState(10000)
  const [currency, setCurrency] = useState('KZT')
  const [drawAt, setDrawAt] = useState(inDays(3))
  const [giftAt, setGiftAt] = useState(inDays(14))
  const [template, setTemplate] = useState<GroupTemplate | null>(null)
  const templates = useQuery({
    queryKey: ['templates'],
    queryFn: () => api<{ templates: GroupTemplate[] }>('/group-templates'),
  })
  /** Spec 021 (N7): a template fills the form, every field stays editable. */
  const apply = (t: GroupTemplate) => {
    setTemplate(t)
    const [a, b] = t.budget[currency] ?? t.budget.KZT
    setMin(a)
    setMax(b)
    setDrawAt(inDays(t.draw_in_days))
    setGiftAt(inDays(t.gift_in_days))
    if (!title) setTitle(`${t.title} ${new Date().getFullYear()}`)
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const g = await api<GroupDetail>('/groups', {
        body: {
          title,
          budget_min: min,
          budget_max: max,
          currency,
          draw_at: new Date(drawAt).toISOString(),
          gift_at: new Date(giftAt).toISOString(),
          template: template?.key ?? null,
        },
      })
      qc.invalidateQueries({ queryKey: ['groups'] })
      navigate(`/g/${g.id}`, { replace: true })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <TopBar title="Новая группа" back="/" />
      {templates.data && (
        <div className="tpl-grid">
          {templates.data.templates.map((t) => {
            const Icon = t.key === 'office' ? IconBuildingSkyscraper : t.key === 'family' ? IconHome : IconUsers
            return (
              <button key={t.key} type="button" className={`tpl${template?.key === t.key ? ' on' : ''}`} onClick={() => apply(t)}>
                <Icon size={24} />
                <span>{t.title}</span>
              </button>
            )
          })}
        </div>
      )}
      {template && <div className="note small">{template.hint}</div>}
      <form className="card stack" onSubmit={submit}>
        <Field label="Название">
          <input className="input" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: Офис 2026" />
        </Field>

        <Field label="Бюджет подарка" hint="Бюджет учитывается везде: в вишлистах, подсказках и оценке подарка">
          <div className="chips" style={{ marginBottom: 8 }}>
            {PRESETS.map(([a, b]) => (
              <button
                type="button"
                key={a}
                className={`chip${min === a && max === b ? ' on' : ''}`}
                onClick={() => {
                  setMin(a)
                  setMax(b)
                }}
              >
                {a.toLocaleString('ru-RU')} - {b.toLocaleString('ru-RU')}
              </button>
            ))}
          </div>
          <div className="row">
            <input className="input" type="number" min={0} inputMode="numeric" aria-label="От" value={min} onChange={(e) => setMin(Number(e.target.value))} />
            <input className="input" type="number" min={0} inputMode="numeric" aria-label="До" value={max} onChange={(e) => setMax(Number(e.target.value))} />
            <select className="select" style={{ width: 96 }} value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label="Валюта">
              <option value="KZT">₸</option>
              <option value="RUB">₽</option>
              <option value="USD">$</option>
              <option value="EUR">€</option>
            </select>
          </div>
        </Field>

        <Field label="Дата жеребьевки" hint="В это время жеребьевка пройдет сама, если организатор не запустит ее раньше">
          <input className="input" type="datetime-local" required value={drawAt} onChange={(e) => setDrawAt(e.target.value)} />
        </Field>
        <Field label="Дата вручения">
          <input className="input" type="datetime-local" required value={giftAt} onChange={(e) => setGiftAt(e.target.value)} />
        </Field>

        <ErrorText error={error} />
        <button className="btn primary block" disabled={busy || !title}>Создать группу</button>
      </form>
    </>
  )
}
