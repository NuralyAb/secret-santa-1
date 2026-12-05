import type { BadgeKey, RevealPair } from '../../api/types'
import { Avatar } from '../../components/ui'
import { BadgeIcons } from '../achievements/Badges'
import { tr } from '../../lib/i18n'

/** R1: givers on a circle, an arrow from each Santa to their receiver, drawn one after another. */
export function RevealCircle({ list, badges, big = false }: { list: RevealPair[]; badges?: Map<string, BadgeKey[]>; big?: boolean }) {
  const n = list.length
  const at = (i: number) => {
    const angle = (i / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2
    return { x: 50 + 40 * Math.cos(angle), y: 50 + 40 * Math.sin(angle) }
  }
  // arrows giver -> receiver: the list comes in gift chains, so most arrows go to the next node
  const arrows = list.flatMap((p, i) => {
    const j = list.findIndex((q) => q.giver.user_id === p.receiver.user_id)
    if (j < 0 || j === i) return []
    const a = at(i)
    const b = at(j)
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    const cut = Math.min(10, len / 3) / len // stop short of the avatars
    const s = { x: a.x + (b.x - a.x) * cut, y: a.y + (b.y - a.y) * cut }
    const e = { x: b.x - (b.x - a.x) * cut, y: b.y - (b.y - a.y) * cut }
    const c = { x: (s.x + e.x) / 2 + (50 - (s.x + e.x) / 2) * 0.35, y: (s.y + e.y) / 2 + (50 - (s.y + e.y) / 2) * 0.35 }
    return [{ i, d: `M${s.x},${s.y} Q${c.x},${c.y} ${e.x},${e.y}` }]
  })
  return (
      <div className={`circle${big ? ' big' : ''}`} aria-hidden>
        <svg className="circle-arrows" viewBox="0 0 100 100">
          <defs>
            <marker id="arrow-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10z" fill="currentColor" />
            </marker>
          </defs>
          {arrows.map((ar) => (
            <path key={ar.i} d={ar.d} pathLength={1} markerEnd="url(#arrow-head)"
              style={{ animationDelay: `${n * 0.25 + ar.i * 0.35}s` }} />
          ))}
        </svg>
        {list.map((p, i) => {
          const { x, y } = at(i)
          return (
            <div
              key={i}
              className="node"
              style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.25}s` }}
            >
              <Avatar name={p.giver.name} url={p.giver.avatar_url} size={44} />
              <span className="ellipsis" style={{ maxWidth: big ? 120 : 84 }}>{p.giver.name}</span>
              <BadgeIcons keys={badges?.get(p.giver.user_id)} />
              {p.backup && <small className="muted">{tr('запасной')}</small>}
            </div>
          )
        })}
      </div>
  )
}
