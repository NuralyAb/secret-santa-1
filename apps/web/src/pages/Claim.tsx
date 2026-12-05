import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { IconGift } from '@tabler/icons-react'
import { api } from '../api/client'
import { haptic } from '../lib/telegram'
import { ErrorText, Spinner, TopBar } from '../components/ui'
import { tr } from '../lib/i18n'

/** Spec 027 (N13): the receiver scanned the QR code on the gift. */
export default function Claim() {
  const { token = '' } = useParams()
  const [result, setResult] = useState<{ group_id: string; group_title: string } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const done = useRef(false)

  useEffect(() => {
    if (done.current) return
    done.current = true
    api<{ group_id: string; group_title: string }>(`/claim/${token}`, { method: 'POST' })
      .then((r) => {
        haptic('success')
        setResult(r)
      })
      .catch(setError)
  }, [token])

  return (
    <>
      <TopBar title={tr('Подарок')} back="/" />
      {!result && !error && <Spinner />}
      {result && (
        <div className="hero center">
          <IconGift size={44} className="accent" />
          <h2>{tr('С праздником!')}</h2>
          <p>{tr('Подарок в группе "{title}" отмечен полученным. Ваш Санта узнает, что вы его открыли.', { title: result.group_title })}</p>
          <Link className="btn primary block" to={`/g/${result.group_id}/chat/santa`}>{tr('Сказать Санте спасибо')}</Link>
        </div>
      )}
      {error != null && (
        <div className="card stack">
          <ErrorText error={error} />
          <p className="small muted" style={{ margin: 0 }}>{tr('Этот код не для вас или устарел. Если подарок ваш, отметьте получение в группе.')}</p>
          <Link className="btn ghost block" to="/">{tr('На главную')}</Link>
        </div>
      )}
    </>
  )
}
