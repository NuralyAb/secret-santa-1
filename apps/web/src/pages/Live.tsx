import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { IconArrowLeft, IconMaximize, IconPlayerPlay } from '@tabler/icons-react'
import { api } from '../api/client'
import type { GroupDetail, Progress, RevealPair } from '../api/types'
import { Avatar, Bar, ErrorText, Spinner } from '../components/ui'
import { Logo } from '../components/brand/Logo'
import { dateTime } from '../lib/format'
import { tr } from '../lib/i18n'
import { Confetti } from '../features/celebrate/Confetti'
import { RevealCircle } from '../features/celebrate/RevealCircle'
import { RevealShow } from '../features/celebrate/RevealShow'
import { YearCard } from '../features/celebrate/YearCard'
import { GroupTree } from '../features/tree/GroupTree'

type VoteState = { open: boolean; yes: number; no: number; total: number; needed: number; revealed: boolean }

const POLL = 3_000

function Qr({ url }: { url: string }) {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#3A0C1D', light: '#FFFFFF' } }).then(setSvg, () => setSvg(''))
  }, [url])
  return <div className="live-qr" role="img" aria-label={tr('QR-код приглашения')} dangerouslySetInnerHTML={{ __html: svg }} />
}

/** Stage 1: scan to join, faces pop in as people join. */
function Lobby({ g, act, busy }: { g: GroupDetail; act: (fn: () => Promise<unknown>) => void; busy: boolean }) {
  const short = g.invite.web.replace(/^https?:\/\//, '')
  return (
    <div className="live-lobby">
      <div className="live-join">
        <Qr url={g.invite.web} />
        <div className="live-link">{short}</div>
      </div>
      <div className="live-side">
        <h1>{tr('Сканируйте и вступайте')}</h1>
        <p className="live-sub">{tr('Наведите камеру телефона на QR-код. Жеребьевка начнется, когда все будут в группе.')}</p>
        <div className="live-count" aria-live="polite">
          <b>{g.members.length}</b> {tr('в группе')}
        </div>
        <div className="live-faces">
          {g.members.map((m) => (
            <div key={m.user_id} className="live-face">
              <Avatar name={m.name} url={m.avatar_url} size={64} />
              <span>{m.name}</span>
            </div>
          ))}
        </div>
        <button className="btn gold live-cta" disabled={busy || g.members.length < 3}
          onClick={() => act(() => api(`/groups/${g.id}/draw`, { method: 'POST' }))}>
          {tr('Провести жеребьевку')}
        </button>
        {g.members.length < 3 && <p className="live-sub">{tr('Нужно минимум 3 участника.')}</p>}
      </div>
    </div>
  )
}

/** Stage 2: drawn. No pairs here: everyone opens their own on the phone. */
function Drawn({ g, vote, act, busy }: { g: GroupDetail; vote: VoteState | undefined; act: (fn: () => Promise<unknown>) => void; busy: boolean }) {
  const progress = useQuery({
    queryKey: ['progress', g.id],
    queryFn: () => api<Progress>(`/groups/${g.id}/progress`),
    refetchInterval: POLL,
  })
  const early = new Date(g.gift_at).getTime() > Date.now()
  if (vote?.open) {
    return (
      <div className="live-center">
        <h1>{tr('Раскрываем, кто кому дарил?')}</h1>
        <p className="live-sub">{tr('Голосуйте в приложении на телефоне.')}</p>
        <div className="live-big" aria-live="polite">
          <b>{vote.yes}</b> / {vote.needed}
        </div>
        <p className="live-sub">{tr('голосов "за" нужно для раскрытия')}</p>
        <div className="live-bar"><Bar value={vote.yes} total={vote.needed} /></div>
      </div>
    )
  }
  return (
    <div className="live-center">
      <Confetti count={48} />
      <h1>{tr('Жеребьевка прошла!')}</h1>
      <p className="live-sub">{tr('Откройте приложение на телефоне: там ваш подопечный. Никому не показывайте!')}</p>
      <div className="live-tree"><GroupTree groupId={g.id} poll={POLL} big /></div>
      {progress.data && (
        <div className="live-stats">
          <div><b>{progress.data.bought}</b><span>{tr('из {n} купили подарок', { n: progress.data.total })}</span></div>
          <div><b>{progress.data.received}</b><span>{tr('из {n} получили', { n: progress.data.total })}</span></div>
        </div>
      )}
      {early ? (
        <p className="live-sub">{tr('Раскрытие откроется {date}.', { date: dateTime(g.gift_at) })}</p>
      ) : (
        <button className="btn gold live-cta" disabled={busy}
          onClick={() => act(() => api(`/groups/${g.id}/reveal/vote-start`, { method: 'POST' }))}>
          {tr('Открыть голосование за раскрытие')}
        </button>
      )}
    </div>
  )
}

/** Stage 3: revealed. The circle, one by one, the year card. */
function Revealed({ g }: { g: GroupDetail }) {
  const [show, setShow] = useState(false)
  const pairs = useQuery({ queryKey: ['reveal', g.id], queryFn: () => api<RevealPair[]>(`/groups/${g.id}/reveal`) })
  const list = pairs.data ?? []
  return (
    <div className="live-revealed">
      <div className="live-circle">
        <h1>{tr('Кто кому дарил')}</h1>
        <RevealCircle list={list} big />
        {list.length > 0 && (
          <button className="btn gold live-cta" onClick={() => setShow(true)}>
            <IconPlayerPlay size={22} /> {tr('Раскрыть по одному')}
          </button>
        )}
      </div>
      <div className="live-year"><YearCard groupId={g.id} /></div>
      {show && <RevealShow pairs={list} onClose={() => setShow(false)} />}
    </div>
  )
}

/** N19: the shared screen for an office party. Organizer only; shows what the organizer may see, nothing more. */
export default function Live() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const q = useQuery({ queryKey: ['group', id], queryFn: () => api<GroupDetail>(`/groups/${id}`), refetchInterval: POLL })
  const g = q.data
  const vote = useQuery({
    queryKey: ['reveal-vote', id],
    queryFn: () => api<VoteState>(`/groups/${id}/reveal/vote`),
    refetchInterval: POLL,
    enabled: g?.status === 'drawn',
  })
  useEffect(() => {
    if (vote.data?.revealed) qc.invalidateQueries({ queryKey: ['group', id] })
  }, [vote.data?.revealed, qc, id])

  if (q.isLoading) return <Spinner />
  if (!g) return <ErrorText error={q.error} />
  if (!g.is_organizer) return <Navigate to={`/g/${id}`} replace />

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await qc.invalidateQueries({ queryKey: ['group', id] })
      await qc.invalidateQueries({ queryKey: ['reveal-vote', id] })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const full = () => document.documentElement.requestFullscreen?.().catch(() => undefined)

  return createPortal(
    <main className="live" aria-label={tr('Режим мероприятия')}>
      <header className="live-top">
        <Link className="live-icon" to={`/g/${id}`} aria-label={tr('Назад')}><IconArrowLeft /></Link>
        <Logo dark />
        <span className="live-title">{g.title}</span>
        <button className="live-icon" onClick={full} aria-label={tr('На весь экран')}><IconMaximize /></button>
      </header>
      {g.status === 'open' && <Lobby g={g} act={act} busy={busy} />}
      {g.status === 'drawn' && <Drawn g={g} vote={vote.data} act={act} busy={busy} />}
      {g.status === 'revealed' && <Revealed g={g} />}
      <div className="live-error"><ErrorText error={error} /></div>
    </main>,
    document.body,
  )
}
