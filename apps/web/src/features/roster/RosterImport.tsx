import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { IconTrash } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { RosterInvite, RosterResult } from '../../api/types'
import { ErrorText } from '../../components/ui'
import { tr } from '../../lib/i18n'

/** Spec 036: the organizer pastes or uploads a list of colleagues; each gets an invite by email. */
export function RosterImport({ groupId, onChange }: { groupId: string; onChange: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<RosterResult | null>(null)
  const [error, setError] = useState<unknown>(null)
  const list = useQuery({ queryKey: ['roster', groupId], queryFn: () => api<RosterInvite[]>(`/groups/${groupId}/roster`) })

  const readFile = async (file: File | undefined) => {
    if (file) setText(await file.text())
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      setResult(await api<RosterResult>(`/groups/${groupId}/roster`, { body: { text } }))
      setText('')
      list.refetch()
      onChange()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const cancel = async (id: string) => {
    try {
      await api(`/groups/${groupId}/roster/${id}`, { method: 'DELETE' })
      list.refetch()
    } catch (err) {
      setError(err)
    }
  }

  const rows = list.data ?? []
  const waiting = rows.filter((r) => !r.joined).length

  return (
    <>
      <div className="section-title">{tr('Пригласить списком')}</div>
      <form className="card stack" onSubmit={submit}>
        <p className="small muted" style={{ margin: 0 }}>
          {tr('Для команды или компании. Одна строка: почта, имя, отдел. Коллеги из одного отдела не дарят друг другу. Подойдет CSV из Excel или Google Таблиц.')}
        </p>
        <textarea
          className="textarea roster-text"
          aria-label={tr('Список участников')}
          placeholder={'aigerim@company.kz, Айгерим, Маркетинг\ndaniyar@company.kz, Данияр, Продажи'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="row roster-actions">
          <label className="btn ghost">
            {tr('Загрузить CSV')}
            <input type="file" accept=".csv,.txt,text/csv,text/plain" hidden
              onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          <button className="btn pine grow" disabled={busy || text.trim().length < 3}>
            {busy ? tr('Отправляем приглашения') : tr('Пригласить')}
          </button>
        </div>
        {result && (
          <div className="note ok">
            {tr('Приглашено: {n}. Сразу в группе: {j}. Уже были в группе: {a}.', { n: result.invited, j: result.joined, a: result.already })}
            {result.duplicates > 0 && ' ' + tr('Повторов пропущено: {n}.', { n: result.duplicates })}
          </div>
        )}
        {result && result.invalid_count > 0 && (
          <div className="note bad">
            {tr('Без почты или с ошибкой, строк: {n}', { n: result.invalid_count })}
            <ul className="roster-invalid">{result.invalid.map((l) => <li key={l}>{l}</li>)}</ul>
          </div>
        )}
        <ErrorText error={error} />
      </form>

      {rows.length > 0 && (
        <>
          <div className="section-title">
            {tr('Приглашены по списку: {n}, ждем: {w}', { n: rows.length, w: waiting })}
          </div>
          <div className="card list roster-list">
            {rows.map((r) => (
              <div className="list-item" key={r.id}>
                <div className="grow ellipsis">
                  <div className="ellipsis">{r.name || r.email}</div>
                  <div className="small muted ellipsis">{[r.name ? r.email : null, r.department].filter(Boolean).join(', ')}</div>
                </div>
                <span className={`badge${r.joined ? '' : ' gold'}`}>{r.joined ? tr('в группе') : tr('ждем')}</span>
                {!r.joined && (
                  <button className="icon-btn" aria-label={tr('Отменить приглашение {email}', { email: r.email })} onClick={() => cancel(r.id)}>
                    <IconTrash size={18} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </>
  )
}
