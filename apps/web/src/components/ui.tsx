import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconChevronLeft } from '@tabler/icons-react'
import { API_URL } from '../api/client'
import { tr } from '../lib/i18n'

export function TopBar({ title, back, right }: { title: ReactNode; back?: string | true; right?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <header className="topbar">
      {back === true ? (
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label={tr('Назад')}>
          <IconChevronLeft />
        </button>
      ) : back ? (
        <Link className="icon-btn" to={back} aria-label={tr('Назад')}>
          <IconChevronLeft />
        </Link>
      ) : null}
      <h1>{title}</h1>
      {right}
    </header>
  )
}

export function Avatar({ name, url, size = 40, secret }: { name: string; url?: string | null; size?: number; secret?: boolean }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
  const src = url && url.startsWith('/') ? `${API_URL}${url}` : url
  return (
    <span className={`avatar${secret ? ' secret' : ''}`} style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {src ? <img src={src} alt="" /> : secret ? '?' : initials || '?'}
    </span>
  )
}

export function Spinner() {
  return <div className="spinner" role="status" aria-label={tr('Загрузка')} />
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null
  const msg = tr(error instanceof Error ? error.message : String(error))
  return <p className="error">{msg}</p>
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function Bar({ value, total, tone }: { value: number; total: number; tone?: 'red' }) {
  const pct = total ? Math.round((value / total) * 100) : 0
  return (
    <div className={`progress${tone ? ` ${tone}` : ''}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${pct}%` }} />
    </div>
  )
}
