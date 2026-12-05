/** Spec 023 (N9): kk / ru / en. Russian text is the key; missing translations fall back to it. */
import { useSyncExternalStore } from 'react'

export type Lang = 'ru' | 'kk' | 'en'
export const LANGS: { key: Lang; label: string }[] = [
  { key: 'kk', label: 'Қазақша' },
  { key: 'ru', label: 'Русский' },
  { key: 'en', label: 'English' },
]
const KEY = 'sm_lang'
type Dict = Record<string, string>
// Dictionaries are loaded on demand: a Russian reader never downloads kk or en.
const LOADERS: Record<Exclude<Lang, 'ru'>, () => Promise<Dict>> = {
  en: () => import('./en').then((m) => m.en),
  kk: () => import('./kk').then((m) => m.kk),
}
const DICTS: Partial<Record<Lang, Dict>> = {}

/** Fetch the dictionary for a language once. Call before showing text in it. */
export async function loadLang(l: Lang): Promise<void> {
  if (l === 'ru' || DICTS[l]) return
  DICTS[l] = await LOADERS[l]()
}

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

let latest = 0

/**
 * Switch language once its dictionary is loaded. Returns false if a newer switch
 * started meanwhile (that one wins). Throws if the dictionary cannot be loaded;
 * then nothing changes, neither on screen nor in storage.
 */
export async function setLang(next: Lang, remember = true): Promise<boolean> {
  const ticket = ++latest
  await loadLang(next)
  if (ticket !== latest) return false
  if (remember) localStorage.setItem(KEY, next)
  if (next === lang) return true
  lang = next
  document.documentElement.lang = next
  listeners.forEach((l) => l())
  return true
}

/** Startup could not load the dictionary: show Russian (the source text) without saving the choice. */
export function fallbackToSource() {
  lang = 'ru'
  document.documentElement.lang = 'ru'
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
  let out = DICTS[lang]?.[text] ?? text
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v))
  return out
}

export function intlLocale(): string {
  return lang === 'kk' ? 'kk-KZ' : lang === 'en' ? 'en-GB' : 'ru-RU'
}
