import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { IconTrash } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { Exclusions } from '../../api/types'
import { toLocalInput } from '../../lib/format'
import { Avatar, ErrorText, Field, TopBar } from '../../components/ui'
import { useGroup } from './GroupLayout'
import { RosterImport } from '../../features/roster/RosterImport'
import { tr } from '../../lib/i18n'

/** Organizer only, before the draw: budget, dates, exclusions, families, members. */
export default function Settings() {
  const { group: g, refetch } = useGroup()
  const navigate = useNavigate()
  const [title, setTitle] = useState(g.title)
  const [min, setMin] = useState(g.budget_min)
  const [max, setMax] = useState(g.budget_max)
  const [drawAt, setDrawAt] = useState(toLocalInput(new Date(g.draw_at)))
  const [giftAt, setGiftAt] = useState(toLocalInput(new Date(g.gift_at)))
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState(false)

  const ex = useQuery({ queryKey: ['exclusions', g.id], queryFn: () => api<Exclusions>(`/groups/${g.id}/exclusions`) })
  const [pairs, setPairs] = useState<[string, string][]>([])
  const [families, setFamilies] = useState<Record<string, string | null>>({})
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [check, setCheck] = useState<Exclusions | null>(null)
  // Each save sends the whole state: build every change on the latest one (not on this render's copy)
  // and send one request at a time, so two quick edits never overwrite each other.
  const latest = useRef<{ pairs: [string, string][]; families: Record<string, string | null> }>({ pairs: [], families: {} })
  const queue = useRef<Promise<void>>(Promise.resolve())
  const seq = useRef(0)

  useEffect(() => {
    if (ex.data) {
      latest.current = { pairs: ex.data.pairs, families: ex.data.families }
      setPairs(ex.data.pairs)
      setFamilies(ex.data.families)
      setCheck(ex.data)
    }
  }, [ex.data])

  useEffect(() => {
    if (!g.is_organizer || g.status !== 'open') navigate(`/g/${g.id}`, { replace: true })
  }, [g, navigate])

  const name = (id: string) => g.members.find((m) => m.user_id === id)?.name ?? '?'

  const saveMain = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      await api(`/groups/${g.id}`, {
        method: 'PATCH',
        body: {
          title,
          budget_min: min,
          budget_max: max,
          draw_at: new Date(drawAt).toISOString(),
          gift_at: new Date(giftAt).toISOString(),
        },
      })
      refetch()
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
    } catch (err) {
      setError(err)
    }
  }

  type ExState = typeof latest.current
  const saveExclusions = (change: (cur: ExState) => ExState) => {
    setError(null)
    const next = change(latest.current)
    latest.current = next
    setPairs(next.pairs)
    setFamilies(next.families)
    const id = ++seq.current
    queue.current = queue.current.then(async () => {
      try {
        const r = await api<Exclusions>(`/groups/${g.id}/exclusions`, { method: 'PUT', body: latest.current })
        if (id !== seq.current) return // a newer change is queued and will send everything
        latest.current = { pairs: r.pairs, families: r.families }
        setPairs(r.pairs)
        setFamilies(r.families)
        setCheck(r)
      } catch (err) {
        setError(err)
      }
    })
  }

  const remove = async (uid: string) => {
    if (!confirm(tr('Удалить {name} из группы?', { name: name(uid) }))) return
    try {
      await api(`/groups/${g.id}/members/${uid}`, { method: 'DELETE' })
      refetch()
      ex.refetch()
    } catch (err) {
      setError(err)
    }
  }

  return (
    <>
      <TopBar title={tr('Настройки группы')} back={`/g/${g.id}`} />
      <form className="card stack" onSubmit={saveMain}>
        <Field label={tr('Название')}>
          <input className="input" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={tr('Бюджет, {cur}', { cur: g.currency })} hint={tr('Изменение бюджета пересчитает отметки в вишлистах')}>
          <div className="row">
            <input className="input" type="number" min={0} aria-label={tr('От')} value={min} onChange={(e) => setMin(Number(e.target.value))} />
            <input className="input" type="number" min={0} aria-label={tr('До')} value={max} onChange={(e) => setMax(Number(e.target.value))} />
          </div>
        </Field>
        <Field label={tr('Жеребьевка')}>
          <input className="input" type="datetime-local" value={drawAt} onChange={(e) => setDrawAt(e.target.value)} />
        </Field>
        <Field label={tr('Вручение')}>
          <input className="input" type="datetime-local" value={giftAt} onChange={(e) => setGiftAt(e.target.value)} />
        </Field>
        <button className="btn pine block">{saved ? tr('Сохранено') : tr('Сохранить')}</button>
      </form>

      <RosterImport groupId={g.id} onChange={() => { refetch(); ex.refetch() }} />

      <div className="section-title">{tr('Исключения')}</div>
      <div className="card stack">
        <p className="small muted" style={{ margin: 0 }}>
          {tr('Эти двое не будут дарить друг другу. Участники одной семьи тоже не попадут друг на друга.')}
        </p>
        {pairs.map(([x, y], i) => (
          <div className="row between" key={`${x}-${y}`}>
            <span>{tr('{a} и {b}', { a: name(x), b: name(y) })}</span>
            <button className="icon-btn" aria-label={tr('Удалить исключение')} onClick={() => saveExclusions((c) => ({ ...c, pairs: c.pairs.filter((_, j) => j !== i) }))}>
              <IconTrash size={18} />
            </button>
          </div>
        ))}
        <div className="row">
          <select className="select grow" value={a} onChange={(e) => setA(e.target.value)} aria-label={tr('Первый участник')}>
            <option value="">{tr('Кто')}</option>
            {g.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
          </select>
          <select className="select grow" value={b} onChange={(e) => setB(e.target.value)} aria-label={tr('Второй участник')}>
            <option value="">{tr('С кем')}</option>
            {g.members.filter((m) => m.user_id !== a).map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
          </select>
        </div>
        <button
          className="btn ghost block"
          disabled={!a || !b || a === b}
          onClick={() => {
            saveExclusions((c) => ({ ...c, pairs: [...c.pairs, [a, b]] }))
            setA('')
            setB('')
          }}
        >
          {tr('Добавить исключение')}
        </button>
        {check && !check.feasible && <div className="note bad">{check.reason}</div>}
        {check?.feasible && pairs.length > 0 && <div className="note ok">{tr('Жеребьевка с такими ограничениями возможна.')}</div>}
      </div>

      <div className="section-title">{tr('Участники и семьи')}</div>
      <div className="card list">
        {g.members.map((m) => (
          <div className="list-item" key={m.user_id}>
            <Avatar name={m.name} url={m.avatar_url} size={36} />
            <span className="grow ellipsis">{m.name}</span>
            <input
              className="input"
              style={{ width: 110, minHeight: 40 }}
              placeholder={tr('Семья')}
              aria-label={tr('Семья для {name}', { name: m.name })}
              defaultValue={families[m.user_id] ?? ''}
              key={`${m.user_id}-${families[m.user_id] ?? ''}`}
              onBlur={(e) => {
                const v = e.target.value.trim() || null
                if (v !== (latest.current.families[m.user_id] ?? null)) {
                  saveExclusions((c) => ({ ...c, families: { ...c.families, [m.user_id]: v } }))
                }
              }}
            />
            {m.role !== 'organizer' && (
              <button className="icon-btn" aria-label={tr('Удалить {name}', { name: m.name })} onClick={() => remove(m.user_id)}>
                <IconTrash size={18} />
              </button>
            )}
          </div>
        ))}
      </div>
      <ErrorText error={error} />
    </>
  )
}
