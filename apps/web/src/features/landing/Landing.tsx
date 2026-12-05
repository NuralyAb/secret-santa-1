import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { tr } from '../../lib/i18n'
import { LangSwitch } from '../../components/brand/LangSwitch'
import { ThemeToggle } from '../../components/brand/ThemeSwitch'
import { Logo } from '../../components/brand/Logo'
import { setHeaderColor } from '../../lib/theme'
import { AnonymityLink } from '../../components/AnonymityLink'

/** Spec 009 (landing): one festive first screen instead of two plain cards.
 *  Every animation is decorative, aria-hidden, and stops under prefers-reduced-motion. */

const BULBS = 11
const BULB_COLORS = ['#F0C674', '#FFF1D6', '#FF8FB1']

function Garland() {
  const xs = Array.from({ length: BULBS }, (_, i) => 3 + (i * 94) / (BULBS - 1))
  const d = xs.reduce((p, x, i) => (i === 0 ? `M0,3 Q${x / 2},9 ${x},6` : `${p} Q${(xs[i - 1] + x) / 2},16 ${x},6`), '') + ' Q98.5,9 100,3'
  return (
    <div className="garland" aria-hidden="true">
      <svg viewBox="0 0 100 20" preserveAspectRatio="none">
        <path d={d} fill="none" stroke="rgb(255 255 255 / 0.35)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
      </svg>
      {xs.map((x, i) => (
        <span
          key={i}
          className="bulb"
          style={{ left: `${x}%`, ['--c' as string]: BULB_COLORS[i % 3], animationDelay: `${(i % 4) * 0.45}s` }}
        />
      ))}
    </div>
  )
}

// generated once per page load, outside render, so re-renders never reshuffle the snow
const FLAKES = Array.from({ length: 26 }, () => ({
  left: Math.random() * 100,
  size: 2 + Math.random() * 4,
  dur: 7 + Math.random() * 8,
  delay: -Math.random() * 15,
  drift: (Math.random() - 0.5) * 60,
  o: 0.35 + Math.random() * 0.55,
}))

function HeroSnow() {
  const flakes = FLAKES
  return (
    <div className="hero-snow" aria-hidden="true">
      {flakes.map((f, i) => (
        <i
          key={i}
          style={{
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            opacity: f.o,
            animationDuration: `${f.dur}s`,
            animationDelay: `${f.delay}s`,
            ['--drift' as string]: `${f.drift}px`,
          }}
        />
      ))}
    </div>
  )
}

function Sparkle({ x, y, s, delay }: { x: number; y: number; s: number; delay: number }) {
  return (
    <path
      className="spark"
      style={{ animationDelay: `${delay}s` }}
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0,-10 C1,-2 2,-1 10,0 C2,1 1,2 0,10 C-1,2 -2,1 -10,0 C-2,-1 -1,-2 0,-10Z"
      fill="#F0C674"
    />
  )
}

function Gift() {
  return (
    <svg className="gift" viewBox="0 0 160 150" aria-hidden="true">
      <defs>
        <radialGradient id="gift-glow">
          <stop offset="0%" stopColor="#F0C674" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#F0C674" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="gift-box" x1="0" x2="1">
          <stop offset="0%" stopColor="#E0557E" />
          <stop offset="100%" stopColor="#B32D57" />
        </linearGradient>
      </defs>
      <circle className="glow" cx="80" cy="82" r="68" fill="url(#gift-glow)" />
      <ellipse cx="80" cy="138" rx="46" ry="6" fill="rgb(0 0 0 / 0.25)" />
      <g className="box">
        <rect x="38" y="70" width="84" height="64" rx="7" fill="url(#gift-box)" />
        <rect x="72" y="70" width="16" height="64" fill="#F0C674" />
        <rect x="38" y="70" width="84" height="7" fill="rgb(0 0 0 / 0.12)" />
      </g>
      <g className="lid">
        <rect x="32" y="52" width="96" height="21" rx="6" fill="#E8628A" />
        <rect x="71" y="52" width="18" height="21" fill="#F6D58E" />
        <path d="M80,52 C62,26 44,34 52,48 C56,54 70,54 80,52Z" fill="#F0C674" />
        <path d="M80,52 C98,26 116,34 108,48 C104,54 90,54 80,52Z" fill="#E2B04F" />
        <circle cx="80" cy="51" r="6" fill="#F6D58E" />
      </g>
      <Sparkle x={24} y={40} s={0.9} delay={0} />
      <Sparkle x={138} y={30} s={0.7} delay={0.8} />
      <Sparkle x={146} y={92} s={0.5} delay={1.6} />
      <Sparkle x={16} y={100} s={0.55} delay={2.2} />
      <Sparkle x={112} y={14} s={0.45} delay={1.2} />
    </svg>
  )
}

function useCountdown() {
  const calc = () => {
    const now = new Date()
    const target = new Date(now.getFullYear() + 1, 0, 1)
    const ms = Math.max(0, target.getTime() - now.getTime())
    return { d: Math.floor(ms / 864e5), h: Math.floor(ms / 36e5) % 24, m: Math.floor(ms / 6e4) % 60 }
  }
  const [t, setT] = useState(calc)
  useEffect(() => {
    const id = setInterval(() => setT(calc()), 20_000)
    return () => clearInterval(id)
  }, [])
  return t
}

function useReveal() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = ref.current
    if (!root) return
    const items = root.querySelectorAll('.reveal')
    if (!('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('in'))
      return
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('in')
            io.unobserve(e.target)
          }
        }),
      { threshold: 0.2 },
    )
    items.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])
  return ref
}

function Star() {
  return (
    <svg viewBox="-10 -10 20 20" width="12" height="12" aria-hidden="true">
      <path d="M0,-10 C1,-2 2,-1 10,0 C2,1 1,2 0,10 C-1,2 -2,1 -10,0 C-2,-1 -1,-2 0,-10Z" fill="currentColor" />
    </svg>
  )
}

// top edge of the hero gradient, so the Telegram header continues it
const HERO_TOP = '#6e1532'

export default function Landing() {
  const t = useCountdown()
  const ref = useReveal()
  useEffect(() => {
    // lets CSS paint the whole page behind the landing (dark theme: deep wine, no card edges)
    document.documentElement.classList.add('on-landing')
    setHeaderColor(HERO_TOP)
    return () => {
      document.documentElement.classList.remove('on-landing')
      setHeaderColor(null)
    }
  }, [])
  const features = [
    tr('Жеребьевка за секунду'),
    tr('Вишлисты'),
    tr('Анонимный чат'),
    tr('Оценка подарка по фото'),
    tr('Складчина'),
    tr('QR-код на подарке'),
    tr('Скрытая доставка'),
  ]

  return (
    <div className="landing" ref={ref}>
      <section className="l-hero">
        <Garland />
        <HeroSnow />
        <div className="l-top">
          <Logo dark size={34} />
          <div className="row" style={{ gap: 6 }}>
            <ThemeToggle className="icon-btn on-dark" />
            <LangSwitch dark />
          </div>
        </div>
        <Gift />
        <h2 className="l-title">
          {tr('Тайный Санта')} <span className="shine">{tr('без хаоса')}</span> {tr('в чатах')}
        </h2>
        <p className="l-sub">{tr('Жеребьевка за секунду, вишлисты, анонимный чат и подсказки, что подарить именно этому человеку.')}</p>
        <div className="l-count" aria-live="off">
          <span>{tr('До Нового года')}</span>
          <b>{t.d}</b>
          <small>{tr('дн.')}</small>
          <b>{String(t.h).padStart(2, '0')}</b>
          <small>{tr('ч')}</small>
          <b>{String(t.m).padStart(2, '0')}</b>
          <small>{tr('мин')}</small>
        </div>
        <div className="l-cta">
          <Link className="btn gold block" to="/quiz">{tr('Узнать свой подарочный тип')}</Link>
          <Link className="btn ghost block" to="/login">{tr('Войти')}</Link>
        </div>
      </section>

      <div className="ticker" aria-hidden="true">
        <div className="track">
          {[...features, ...features].map((f, i) => (
            <span key={i} className={i >= features.length ? 'dup' : undefined}>
              <Star /> {f}
            </span>
          ))}
        </div>
      </div>
      <ul className="sr-only">
        {features.map((f) => <li key={f}>{f}</li>)}
      </ul>

      <section className="l-how">
        <h3 className="reveal">{tr('Как это работает')}</h3>
        <ol className="tl">
          <li className="reveal">
            <span className="bauble">1</span>
            <div>
              <p>{tr('Организатор создает группу с бюджетом и датами')}</p>
              <div className="demo budget" aria-hidden="true">
                <span>5 000 ₸</span>
                <i />
                <span>15 000 ₸</span>
              </div>
            </div>
          </li>
          <li className="reveal">
            <span className="bauble">2</span>
            <div>
              <p>{tr('Участники вступают по ссылке и заполняют вишлист')}</p>
              <div className="demo pills" aria-hidden="true">
                <span>{tr('Книги')}</span>
                <span>{tr('Кофе')}</span>
                <span>{tr('Музыка')}</span>
                <span>{tr('Путешествия')}</span>
              </div>
            </div>
          </li>
          <li className="reveal">
            <span className="bauble">3</span>
            <div>
              <p>{tr('Жеребьевка проходит на сервере, пару видит только Санта')}</p>
              <div className="flip" aria-hidden="true">
                <div className="flip-inner">
                  <div className="face front">?</div>
                  <div className="face back">
                    <small>{tr('Вы дарите')}</small>
                    <b>{tr('Анна')}</b>
                  </div>
                </div>
              </div>
            </div>
          </li>
          <li className="reveal">
            <span className="bauble">4</span>
            <div>
              <p>{tr('Санта пишет подопечному анонимно и проверяет подарок по фото')}</p>
              <div className="demo chat" aria-hidden="true">
                <div className="b them">{tr('Какой цвет тебе нравится?')}</div>
                <div className="b me typing"><i /><i /><i /></div>
              </div>
            </div>
          </li>
        </ol>
        <AnonymityLink className="l-anon" />
      </section>

      <section className="l-final reveal">
        <div className="stars" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <i key={i} style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53) % 100}%`, animationDelay: `${(i % 5) * 0.6}s` }} />
          ))}
        </div>
        <h3>{tr('Соберите свою группу за минуту')}</h3>
        <p>{tr('Пригласите коллег, семью или друзей по одной ссылке.')}</p>
        <Link className="btn gold block" to="/new">{tr('Создать группу')}</Link>
      </section>
    </div>
  )
}
