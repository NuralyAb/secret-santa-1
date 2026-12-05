import { useQueryClient } from '@tanstack/react-query'
import { api } from '../../api/client'
import { useAuth } from '../../lib/auth'
import { LANGS, setLang, tr, useLang } from '../../lib/i18n'
import type { Lang } from '../../lib/i18n'
import { haptic, showAlert } from '../../lib/telegram'

const SHORT: Record<Lang, string> = { kk: 'KK', ru: 'RU', en: 'EN' }

/** Spec 023 (N9): language is available before sign-in. Signed-in users also get it saved to /me. */
export function useChangeLang() {
  const { me, refresh } = useAuth()
  const qc = useQueryClient()
  return async (l: Lang) => {
    let applied: boolean
    try {
      applied = await setLang(l)
    } catch {
      haptic('error')
      showAlert(tr('Не удалось загрузить язык. Проверьте соединение и попробуйте еще раз.'))
      return
    }
    if (!applied) return // a newer switch won; it saves its own choice
    if (!me) return
    await api('/me', { method: 'PATCH', body: { locale: l } }).catch(() => undefined)
    await refresh()
    qc.invalidateQueries()
  }
}

export function LangSwitch({ dark = false }: { dark?: boolean }) {
  const lang = useLang()
  const change = useChangeLang()
  return (
    <div className={`lang-switch${dark ? ' dark' : ''}`} role="group" aria-label={tr('Язык')}>
      {LANGS.map((l) => (
        <button
          key={l.key}
          type="button"
          lang={l.key}
          title={l.label}
          aria-label={l.label}
          aria-pressed={lang === l.key}
          className={lang === l.key ? 'on' : ''}
          onClick={() => change(l.key)}
        >
          {SHORT[l.key]}
        </button>
      ))}
    </div>
  )
}
