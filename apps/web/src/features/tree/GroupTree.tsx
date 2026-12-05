import { lazy, Suspense, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { IconGift, IconHandFinger, IconSparkles, IconBulb } from '@tabler/icons-react'
import { api } from '../../api/client'
import type { TreeState } from '../../api/types'
import { tr } from '../../lib/i18n'
import type { TreeCounts } from './scene'

const TreeCanvas = lazy(() => import('./TreeCanvas'))

const ORNAMENT_COLORS = ['#f0c674', '#e0557e', '#ff9a4d', '#f4efe6', '#c8325e', '#9fd0ff']
const seenKey = (id: string) => `sm_tree_${id}`

function readSeen(id: string): TreeState | null {
  try {
    const raw = localStorage.getItem(seenKey(id))
    return raw ? (JSON.parse(raw) as TreeState) : null
  } catch {
    return null
  }
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null
    gl?.getExtension('WEBGL_lose_context')?.loseContext() // only a probe: give the context back
    return !!gl
  } catch {
    return false
  }
}

const rnd = (n: number) => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

// Flat tree spots, spread so that the first n of them cover the whole tree.
const FLAT_SPOTS = Array.from({ length: 24 }, (_, k) => {
  const y = 52 + ((k + 0.5) / 24) * 118
  const half = Math.min(70, (y - 22) * 0.5)
  return { x: 100 + (rnd(k) * 2 - 1) * half * 0.78, y }
})
  .map((p, k) => ({ p, key: (k * 0.618034) % 1 }))
  .sort((a, b) => a.key - b.key)
  .map((s) => s.p)

/** Without WebGL: the same counts on a flat tree. */
function FlatTree({ c }: { c: TreeCounts }) {
  const n = Math.min(c.total, FLAT_SPOTS.length)
  const scale = c.total ? n / c.total : 0
  const lit = Math.round(c.bought * scale)
  const glow = Math.min(lit, Math.round(c.wrapped * scale))
  const gifts = Math.min(c.received, 8)
  const star = c.total > 0 && c.received >= c.total
  return (
    <svg className="tree-flat" viewBox="0 0 200 220" aria-hidden>
      <polygon points="100,90 22,182 178,182" fill="#185638" />
      <polygon points="100,52 36,132 164,132" fill="#1b5e3d" />
      <polygon points="100,18 52,84 148,84" fill="#1f6b45" />
      <rect x="91" y="182" width="18" height="16" fill="#5b3a29" />
      {FLAT_SPOTS.slice(0, n).map((s, k) => {
        const color = ORNAMENT_COLORS[k % ORNAMENT_COLORS.length]
        const state = k < glow ? 'glow' : k < lit ? 'lit' : ''
        return <circle key={k} cx={s.x} cy={s.y} r={5} className={`orn ${state}`} style={state ? { fill: color, color } : undefined} />
      })}
      {Array.from({ length: gifts }, (_, k) => (
        <rect key={k} x={30 + k * 18 + (k > 3 ? 14 : 0)} y={190} width={14} height={12} rx={2}
          fill={['#8c1d40', '#2e7d5b', '#f4efe6', '#c8325e'][k % 4]} />
      ))}
      <polygon className={`tree-flat-star${star ? ' on' : ''}`}
        points="100,2 104,12 115,12 106,18 109,28 100,22 91,28 94,18 85,12 96,12" />
    </svg>
  )
}

/** N20 living tree (spec 034): every member is an ornament; counts only, never whose. */
export function GroupTree({ groupId, poll, big }: { groupId: string; poll?: number; big?: boolean }) {
  const q = useQuery({
    queryKey: ['tree', groupId],
    queryFn: () => api<TreeState>(`/groups/${groupId}/tree`),
    refetchInterval: poll,
  })
  const [seen] = useState(() => readSeen(groupId))
  const [webgl] = useState(hasWebGL)
  const [failed, setFailed] = useState(false)
  const data = q.data

  // Remember what was seen, so the next visit lights only what changed since.
  useEffect(() => {
    if (!data) return
    const t = setTimeout(() => {
      try {
        localStorage.setItem(seenKey(groupId), JSON.stringify(data))
      } catch {
        /* private mode: every visit animates from the start, fine */
      }
    }, 2500)
    return () => clearTimeout(t)
  }, [data, groupId])

  if (!data) return <div className={`tree-card${big ? ' big' : ''}`}><div className="tree-stage"><div className="tree-loading" /></div></div>

  // Where the animation starts; TreeCanvas reads it once, on mount.
  const same = seen !== null && seen.status === data.status
  const from: TreeCounts = same ? seen : { total: data.status === 'open' ? 0 : data.total, bought: 0, wrapped: 0, received: 0 }
  const lit = same ? Math.max(0, data.bought - seen.bought) : 0
  const allIn = data.total > 0 && data.received >= data.total
  const open = data.status === 'open'
  const label = open
    ? tr('Елка группы: игрушек {n}', { n: data.total })
    : tr('Елка группы: горят {lit} из {total}, упакованы {wrapped}, получены {received}', {
        lit: data.bought, total: data.total, wrapped: data.wrapped, received: data.received,
      })

  return (
    <section className={`tree-card${big ? ' big' : ''}`} aria-label={tr('Елка группы')}>
      <div className="tree-stage" role="img" aria-label={label}>
        {webgl && !failed ? (
          <Suspense fallback={<div className="tree-loading" />}>
            <TreeCanvas counts={data} from={from} onFail={() => setFailed(true)} />
          </Suspense>
        ) : (
          <FlatTree c={data} />
        )}
        <div className="tree-head">
          <h3>{tr('Елка группы')}</h3>
          {webgl && !failed && !big && (
            <span className="tree-hint"><IconHandFinger size={14} /> {tr('Крутите пальцем')}</span>
          )}
        </div>
        {lit > 0 && !big && (
          <div className="tree-toast" role="status">
            <IconSparkles size={16} /> {tr('Пока вас не было, зажглось огоньков: {n}', { n: lit })}
          </div>
        )}
      </div>

      {open ? (
        <p className="tree-note">
          {tr('Игрушек на елке: {n}, по одной на участника. Они загорятся, когда Санты купят подарки.', { n: data.total })}
        </p>
      ) : (
        <>
          {allIn && <p className="tree-note gold"><IconSparkles size={16} /> {tr('Все подарки получены, звезда зажглась!')}</p>}
          <div className="tree-stats">
            <div>
              <b>{data.bought}<small>/{data.total}</small></b>
              <span><IconBulb size={14} /> {tr('горят: подарок куплен')}</span>
            </div>
            <div>
              <b>{data.wrapped}</b>
              <span><IconSparkles size={14} /> {tr('сияют: упакован')}</span>
            </div>
            <div>
              <b>{data.received}</b>
              <span><IconGift size={14} /> {tr('под елкой: получен')}</span>
            </div>
          </div>
          {!big && <p className="tree-note muted">{tr('Игрушки не подписаны: видно, сколько подарков готово, но не чьи.')}</p>}
        </>
      )}
    </section>
  )
}
