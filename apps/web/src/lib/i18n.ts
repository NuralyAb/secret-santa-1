/** Spec 023 (N9): kk / ru / en. Russian text is the key; missing translations fall back to it. */
import { useSyncExternalStore } from 'react'
import { en } from './i18n/en'
import { kk } from './i18n/kk'

export type Lang = 'ru' | 'kk' | 'en'
export const LANGS: { key: Lang; label: string }[] = [
  { key: 'kk', label: 'Қазақша' },
  { key: 'ru', label: 'Русский' },
  { key: 'en', label: 'English' },
]
const KEY = 'sm_lang'
const DICTS: Record<Exclude<Lang, 'ru'>, Record<string, string>> = { en, kk }

function pick(code: string | undefined | null): Lang | null {
  const c = (code ?? '').slice(0, 2).toLowerCase()
  return c === 'kk' || c === 'ru' || c === 'en' ? c : null
}

function detect(): Lang {
  const saved = pick(localStorage.getItem(KEY))
  if (saved) return saved
  const tgLang = (window as unknown as { Telegram?: { WebApp?: { initDataUnsafe?: { user?: { language_code?: string } } } } })
    .Telegram?.WebApp?.initDataUnsafe?.user?.language_code
  return pick(tgLang) ?? pick(navigator.language) ?? 'ru'
}

let lang: Lang = detect()
const listeners = new Set<() => void>()
document.documentElement.lang = lang

export function currentLang(): Lang {
  return lang
}

export function hasExplicitLang(): boolean {
  return pick(localStorage.getItem(KEY)) !== null
}

export function setLang(next: Lang, remember = true) {
  if (remember) localStorage.setItem(KEY, next)
  if (next === lang) return
  lang = next
  document.documentElement.lang = next
  listeners.forEach((l) => l())
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => lang,
  )
}

/** tr('Привет, {name}', { name }) */
export function tr(text: string, vars?: Record<string, string | number>): string {
  let out = lang === 'ru' ? text : (DICTS[lang][text] ?? text)
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v))
  return out
}

export function intlLocale(): string {
  return lang === 'kk' ? 'kk-KZ' : lang === 'en' ? 'en-GB' : 'ru-RU'
}
