import type { ProfileCard as Card } from '../lib/api'
import { ARCHETYPE_TEXT, AXIS_TEXT, INTEREST_LABEL, TABOO_LABEL } from '../lib/texts'

export function AxisBars({ axes }: { axes: Record<string, number> }) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      {Object.entries(AXIS_TEXT).map(([key, [left, right]]) => {
        const v = axes[key] ?? 0
        return (
          <div className="axis" key={key}>
            <div className="labels">
              <span>{left}</span>
              <span>{right}</span>
            </div>
            <div className="track">
              <span className="dot" style={{ left: `${((v + 2) / 4) * 100}%` }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function ProfileCard({ card, title }: { card: Card; title?: string }) {
  return (
    <div className="card festive">
      <div className="small muted">{title ?? 'Подарочный профиль'}</div>
      <h3 style={{ fontSize: 22, margin: '4px 0 6px' }}>{card.archetype_label}</h3>
      <p className="muted" style={{ marginTop: 0 }}>{ARCHETYPE_TEXT[card.archetype]}</p>
      <AxisBars axes={card.axes} />
      {card.interests.length > 0 && (
        <>
          <div className="section-title">Интересы</div>
          <div className="chips">
            {card.interests.map((i) => (
              <span className="badge" key={i}>{INTEREST_LABEL[i] ?? i}</span>
            ))}
          </div>
        </>
      )}
      {(card.taboo.length > 0 || card.allergies) && (
        <>
          <div className="section-title">Не дарить</div>
          <div className="chips">
            {card.taboo.map((t) => (
              <span className="badge red" key={t}>{TABOO_LABEL[t] ?? t}</span>
            ))}
            {card.allergies && <span className="badge red">Аллергия: {card.allergies}</span>}
          </div>
        </>
      )}
    </div>
  )
}
