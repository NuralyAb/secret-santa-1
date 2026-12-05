import { IconMoon, IconSun } from '@tabler/icons-react'
import { tr } from '../../lib/i18n'
import { setThemePref, useTheme, useThemePref } from '../../lib/theme'
import type { ThemePref } from '../../lib/theme'

/** One-tap light/dark toggle for the guest landing (spec 009). */
export function ThemeToggle({ className = 'icon-btn' }: { className?: string }) {
  const theme = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      className={className}
      onClick={() => setThemePref(next)}
      aria-label={next === 'dark' ? tr('Темная тема') : tr('Светлая тема')}
      title={next === 'dark' ? tr('Темная тема') : tr('Светлая тема')}
    >
      {theme === 'dark' ? <IconSun size={20} /> : <IconMoon size={20} />}
    </button>
  )
}

const OPTIONS: { key: ThemePref; label: string }[] = [
  { key: 'auto', label: 'Как в системе' },
  { key: 'light', label: 'Светлая' },
  { key: 'dark', label: 'Темная' },
]

/** Profile setting: auto (Telegram or system), light, dark. */
export function ThemeChips() {
  const pref = useThemePref()
  return (
    <div className="chips" role="group" aria-label={tr('Тема')}>
      {OPTIONS.map((o) => (
        <button key={o.key} type="button" aria-pressed={pref === o.key} className={`chip${pref === o.key ? ' on' : ''}`} onClick={() => setThemePref(o.key)}>
          {tr(o.label)}
        </button>
      ))}
    </div>
  )
}
