import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { IconGift } from '@tabler/icons-react'
import { api } from '../lib/api'
import { haptic } from '../lib/telegram'
import { ErrorText, Spinner, TopBar } from '../components/ui'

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
      <TopBar title="Подарок" back="/" />
      {!result && !error && <Spinner />}
      {result && (
        <div className="hero center">
          <IconGift size={44} className="accent" />
          <h2>С праздником!</h2>
          <p>Подарок в группе "{result.group_title}" отмечен полученным. Ваш Санта узнает, что вы его открыли.</p>
          <Link className="btn primary block" to={`/g/${result.group_id}/chat/santa`}>Сказать Санте спасибо</Link>
        </div>
      )}
      {error != null && (
        <div className="card stack">
          <ErrorText error={error} />
          <p className="small muted" style={{ margin: 0 }}>Этот код не для вас или устарел. Если подарок ваш, отметьте получение в группе.</p>
          <Link className="btn ghost block" to="/">На главную</Link>
        </div>
      )}
    </>
  )
}
