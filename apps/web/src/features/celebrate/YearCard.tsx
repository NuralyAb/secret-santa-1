import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { IconDownload, IconShare } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { YearSummary } from '../../api/types'
import { ErrorText } from '../../components/ui'
import { tr } from '../../lib/i18n'

type Stat = { n: number; label: string }

function stats(s: YearSummary): Stat[] {
  const out: Stat[] = [
    { n: s.players, label: tr('Сант') },
    { n: s.gifts, label: tr('подарков') },
    { n: s.reactions, label: tr('реакций') },
    { n: s.badges, label: tr('значков') },
  ]
  if (s.rescued) out.splice(2, 0, { n: s.rescued, label: tr('спасено запасными') })
  return out.slice(0, 4)
}

/** The card as a 1080x1350 picture (an Instagram post or a Telegram story both fit). */
function draw(s: YearSummary): HTMLCanvasElement {
  const W = 1080
  const H = 1350
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const x = c.getContext('2d')
  if (!x) return c
  const bg = x.createRadialGradient(W * 0.2, H * 0.1, 50, W * 0.5, H * 0.6, H)
  bg.addColorStop(0, '#b32d57')
  bg.addColorStop(1, '#3a0c1d')
  x.fillStyle = bg
  x.fillRect(0, 0, W, H)
  // snow
  x.fillStyle = 'rgba(255,255,255,0.18)'
  for (let i = 0; i < 70; i++) {
    const r = ((i * 37) % 7) + 2
    x.beginPath()
    x.arc((i * 151) % W, (i * 263) % H, r, 0, Math.PI * 2)
    x.fill()
  }
  const font = (w: number, size: number) => `${w} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
  x.textAlign = 'center'
  x.fillStyle = '#f0c674'
  x.font = font(700, 40)
  x.fillText(tr('Тайный Санта {year}', { year: s.year }).toUpperCase(), W / 2, 150)
  x.fillStyle = '#fff5f0'
  x.font = font(800, 76)
  wrap(x, s.title, W / 2, 260, W - 160, 88)

  const grid = stats(s)
  const cw = (W - 160) / 2
  grid.forEach((st, i) => {
    const cx = 80 + (i % 2) * cw + cw / 2
    const cy = 470 + Math.floor(i / 2) * 230
    x.fillStyle = 'rgba(255,255,255,0.1)'
    roundRect(x, cx - cw / 2 + 12, cy - 100, cw - 24, 200, 32)
    x.fillStyle = '#f0c674'
    x.font = font(800, 96)
    x.fillText(String(st.n), cx, cy + 10)
    x.fillStyle = '#fff5f0'
    x.font = font(500, 36)
    x.fillText(st.label, cx, cy + 66)
  })

  if (s.best) {
    x.fillStyle = '#f0c674'
    x.font = font(700, 38)
    x.fillText(tr('Лучший подарок года'), W / 2, 1000)
    x.fillStyle = '#fff5f0'
    x.font = font(700, 50)
    wrap(x, `${s.best.giver.name} → ${s.best.receiver.name}`, W / 2, 1075, W - 160, 60)
    if (s.best.item) {
      x.font = font(400, 38)
      x.fillText(s.best.item, W / 2, 1200)
    }
  }
  x.fillStyle = 'rgba(255,245,240,0.6)'
  x.font = font(500, 30)
  x.fillText('SantaMatch', W / 2, H - 60)
  return c
}

function roundRect(x: CanvasRenderingContext2D, l: number, t: number, w: number, h: number, r: number) {
  x.beginPath()
  x.roundRect(l, t, w, h, r)
  x.fill()
}

function wrap(x: CanvasRenderingContext2D, text: string, cx: number, y: number, max: number, lh: number) {
  const words = text.split(' ')
  let line = ''
  let lines = 0
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (x.measureText(t).width > max && line) {
      x.fillText(line, cx, y + lines * lh)
      lines++
      line = w
      if (lines === 2) return
    } else line = t
  }
  x.fillText(line, cx, y + lines * lh)
}

/** N5 + N17 + N18 in one card for the group chat or stories: only what everyone already sees after the reveal. */
export function YearCard({ groupId }: { groupId: string }) {
  const q = useQuery({ queryKey: ['summary', groupId], queryFn: () => api<YearSummary>(`/groups/${groupId}/summary`) })
  const [error, setError] = useState<unknown>(null)
  const s = q.data
  if (!s) return <ErrorText error={q.error} />

  const share = async () => {
    setError(null)
    try {
      const blob = await new Promise<Blob | null>((ok) => draw(s).toBlob(ok, 'image/png'))
      if (!blob) throw new Error(tr('Не удалось создать картинку'))
      const file = new File([blob], `santa-${s.year}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: tr('Итоги года') })
        return
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = file.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(e)
    }
  }

  return (
    <section className="year-card" aria-label={tr('Итоги года')}>
      <div className="year-card-kicker">{tr('Тайный Санта {year}', { year: s.year })}</div>
      <h2>{s.title}</h2>
      <div className="year-card-grid">
        {stats(s).map((st) => (
          <div key={st.label}>
            <b>{st.n}</b>
            <span>{st.label}</span>
          </div>
        ))}
      </div>
      {s.best && (
        <div className="year-card-best">
          <span>{tr('Лучший подарок года')}</span>
          <strong>{s.best.giver.name} → {s.best.receiver.name}</strong>
          {s.best.item && <small>{s.best.item}</small>}
        </div>
      )}
      <button className="btn gold block" onClick={share}>
        {typeof navigator.share === 'function' ? <IconShare size={18} /> : <IconDownload size={18} />} {tr('Поделиться итогами')}
      </button>
      <ErrorText error={error} />
    </section>
  )
}
