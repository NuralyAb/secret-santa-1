const COLORS = ['#E0557E', '#F0C674', '#2F7D5B', '#FFFFFF', '#B32D57']
/** Stable pseudo-random in [0, 1): the same burst every render, no impure calls. */
const rnd = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

/** A one-off burst of paper bits from the center; pure CSS, gone under reduced motion. */
export function Confetti({ count = 36 }: { count?: number }) {
  const bits = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + rnd(i) * 0.4
    const dist = 90 + rnd(i + 100) * 90
    return {
      '--x': `${Math.cos(angle) * dist}px`,
      '--y': `${Math.sin(angle) * dist - 40}px`,
      '--r': `${rnd(i + 200) * 720 - 360}deg`,
      background: COLORS[i % COLORS.length],
      animationDelay: `${rnd(i + 300) * 0.12}s`,
    } as React.CSSProperties
  })
  return (
    <div className="confetti" aria-hidden>
      {bits.map((style, i) => <i key={i} style={style} />)}
    </div>
  )
}
