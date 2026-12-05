import { useEffect, useRef } from 'react'

/** Falling snow on canvas; off when the user prefers reduced motion (spec 009). */
export function Snow() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    let w = 0
    let h = 0
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const resize = () => {
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = w * dpr
      canvas.height = h * dpr
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const count = Math.round(Math.min(70, (w * h) / 14000))
    const flakes = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 1 + Math.random() * 2.4,
      s: 0.3 + Math.random() * 0.8,
      d: Math.random() * Math.PI * 2,
    }))

    let raf = 0
    let frame = 0
    let color = ''
    const tick = () => {
      ctx.clearRect(0, 0, w, h)
      // re-read once a second so a theme switch recolors the flakes
      if (frame++ % 60 === 0) color = getComputedStyle(document.documentElement).getPropertyValue('--flake').trim() || 'rgba(163, 40, 79, 0.16)'
      ctx.fillStyle = color
      for (const f of flakes) {
        f.y += f.s
        f.d += 0.01
        f.x += Math.sin(f.d) * 0.3
        if (f.y > h + 5) {
          f.y = -5
          f.x = Math.random() * w
        }
        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return <canvas ref={ref} className="snow-canvas" aria-hidden />
}
