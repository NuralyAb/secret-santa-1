import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IconExternalLink, IconLink, IconTrash } from '@tabler/icons-react'
import { api } from '../../lib/api'
import type { GroupSummary, LinkPreview, WishItem, Wishlist as WL } from '../../lib/api'
import { budget, money } from '../../lib/format'
import { ErrorText, Field, Spinner, TopBar } from '../../components/ui'
import { useGroup } from './GroupLayout'

export default function Wishlist() {
  const { group: g } = useGroup()
  const qc = useQueryClient()
  const key = ['wishlist', g.id]
  const q = useQuery({ queryKey: key, queryFn: () => api<WL>(`/groups/${g.id}/wishlist`) })
  const groups = useQuery({ queryKey: ['groups'], queryFn: () => api<GroupSummary[]>('/groups') })
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [price, setPrice] = useState('')
  const [comment, setComment] = useState('')
  const [image, setImage] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [previewNote, setPreviewNote] = useState<string | null>(null)

  /** Spec 016 (N2): fill the form from a shop link. */
  const preview = async (link: string) => {
    if (!/^https?:\/\/\S+\.\S+/.test(link)) return
    setPreviewing(true)
    setPreviewNote(null)
    try {
      const p = await api<LinkPreview>('/link-preview', { body: { url: link } })
      if (p.title) setTitle((t) => t || p.title!)
      if (p.price != null && (!p.currency || p.currency === g.currency)) setPrice((x) => x || String(p.price))
      setImage(p.image_url)
      if (!p.title && p.price == null) setPreviewNote('Не получилось прочитать страницу, заполните поля вручную.')
      else if (p.price != null && p.currency && p.currency !== g.currency) setPreviewNote(`Цена на сайте в ${p.currency}, укажите ее в ${g.currency}.`)
    } catch (err) {
      setPreviewNote(err instanceof Error ? err.message : 'Ссылка недоступна')
    } finally {
      setPreviewing(false)
    }
  }
  const [error, setError] = useState<unknown>(null)
  const [metaSaved, setMetaSaved] = useState(false)

  const reload = () => qc.invalidateQueries({ queryKey: key })

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      await api<WishItem>(`/groups/${g.id}/wishlist/items`, {
        body: { title, url: url || null, price: price ? Number(price) : null, comment: comment || null, image_url: image },
      })
      setTitle('')
      setUrl('')
      setPrice('')
      setComment('')
      setImage(null)
      setPreviewNote(null)
      reload()
    } catch (err) {
      setError(err)
    }
  }

  const del = async (id: string) => {
    try {
      await api(`/groups/${g.id}/wishlist/items/${id}`, { method: 'DELETE' })
      reload()
    } catch (err) {
      setError(err)
    }
  }

  const saveMeta = async (form: HTMLFormElement) => {
    const data = new FormData(form)
    try {
      await api(`/groups/${g.id}/wishlist/meta`, {
        method: 'PUT',
        body: { do_not_give: (data.get('dng') as string) || null, sizes: (data.get('sizes') as string) || null },
      })
      setMetaSaved(true)
      setTimeout(() => setMetaSaved(false), 1500)
      reload()
    } catch (err) {
      setError(err)
    }
  }

  const copyFrom = async (src: string) => {
    try {
      await api(`/groups/${g.id}/wishlist/copy-from/${src}`, { method: 'POST' })
      reload()
    } catch (err) {
      setError(err)
    }
  }

  if (q.isLoading) return <Spinner />
  const wl = q.data
  const others = groups.data?.filter((x) => x.id !== g.id) ?? []

  return (
    <>
      <TopBar title="Мой вишлист" />
      <div className="note">
        Бюджет группы: <strong>{budget(g.budget_min, g.budget_max, g.currency)}</strong>. Желания дороже бюджета Санта увидит с пометкой.
      </div>

      <div className="section-title">Желания</div>
      {wl?.items.length === 0 && <div className="card muted center">Пока пусто. Добавьте пару идей, Санте будет проще.</div>}
      {wl && wl.items.length > 0 && (
        <div className="card list">
          {wl.items.map((it) => (
            <div className="list-item" key={it.id}>
              {it.image_url && <img className="thumb" src={it.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}>
                  <strong className="ellipsis">{it.title}</strong>
                  {it.url && (
                    <a href={it.url} target="_blank" rel="noreferrer" aria-label="Открыть ссылку">
                      <IconExternalLink size={16} />
                    </a>
                  )}
                </div>
                <div className="row small muted wrap" style={{ gap: 6 }}>
                  {it.price != null && <span>{money(it.price, g.currency)}</span>}
                  {it.over_budget && <span className="badge red">Выше бюджета</span>}
                  {it.comment && <span>{it.comment}</span>}
                </div>
              </div>
              <button className="icon-btn" aria-label="Удалить" onClick={() => del(it.id)}>
                <IconTrash size={18} />
              </button>
            </div>
          ))}
        </div>
      )}

      <form className="card stack" onSubmit={add}>
        <h3 style={{ margin: 0 }}>Добавить желание</h3>
        <div className="row">
          <IconLink size={20} className="muted" />
          <input
            className="input"
            type="url"
            placeholder="Ссылка на товар: Kaspi, Wildberries, Ozon"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onPaste={(e) => preview(e.clipboardData.getData('text').trim())}
            onBlur={() => url && !title && preview(url.trim())}
          />
        </div>
        {previewing && <div className="small muted">Читаем страницу товара...</div>}
        {previewNote && <div className="small muted">{previewNote}</div>}
        <div className="row">
          {image && <img className="thumb" src={image} alt="" referrerPolicy="no-referrer" onError={() => setImage(null)} />}
          <input className="input" required maxLength={200} placeholder="Что хочется" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="row">
          <input className="input" type="number" min={0} inputMode="numeric" placeholder={`Цена, ${g.currency}`} value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        {price && Number(price) > g.budget_max && <div className="note bad">Это дороже бюджета группы. Санта может не уложиться.</div>}
        <input className="input" maxLength={1000} placeholder="Комментарий: цвет, размер, модель" value={comment} onChange={(e) => setComment(e.target.value)} />
        <button className="btn primary block" disabled={!title}>Добавить</button>
      </form>

      {others.length > 0 && wl?.items.length === 0 && (
        <div className="card stack">
          <div className="small muted">Скопировать вишлист из другой группы</div>
          <div className="chips">
            {others.map((o) => (
              <button key={o.id} className="chip" onClick={() => copyFrom(o.id)}>{o.title}</button>
            ))}
          </div>
        </div>
      )}

      {wl && (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault()
            saveMeta(e.currentTarget)
          }}
        >
          <Field label="Что мне точно не дарить">
            <textarea className="textarea" name="dng" maxLength={1000} defaultValue={wl.do_not_give ?? ''} />
          </Field>
          <Field label="Размеры">
            <input className="input" name="sizes" maxLength={500} placeholder="Одежда M, обувь 39" defaultValue={wl.sizes ?? ''} />
          </Field>
          <button className="btn ghost block">{metaSaved ? 'Сохранено' : 'Сохранить'}</button>
        </form>
      )}
      <ErrorText error={error} />
    </>
  )
}
