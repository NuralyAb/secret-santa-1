/** Spec 009: light and dark theme. "auto" follows Telegram colorScheme, then the system. */
import { useSyncExternalStore } from 'react'

export type ThemePref = 'auto' | 'light' | 'dark'
export type Theme = 'light' | 'dark'

const KEY = 'sm_theme'
const BG: Record<Theme, string> = { light: '#F7F4F1', dark: '#161114' }
const listeners = new Set<() => void>()
const media = window.matchMedia('(prefers-color-scheme: dark)')

type TgTheme = {
  colorScheme?: Theme
  onEvent?: (e: string, cb: () => void) => void
  setHeaderColor?: (c: string) => void
  setBackgroundColor?: (c: string) => void
}
const tgApp = (): TgTheme | undefined =>
  (window as unknown as { Telegram?: { WebApp?: TgTheme & { initData?: string } } }).Telegram?.WebApp?.initData
    ? (window as unknown as { Telegram: { WebApp: TgTheme } }).Telegram.WebApp
    : undefined

function readPref(): ThemePref {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' ? v : 'auto'
}

let pref: ThemePref = readPref()
let theme: Theme = resolve()
// A screen with a full-bleed colored top (the landing hero) paints the Telegram header to match it.
let header: string | null = null

function resolve(): Theme {
  if (pref !== 'auto') return pref
  const tg = tgApp()?.colorScheme
  if (tg) return tg
  return media.matches ? 'dark' : 'light'
}

function apply() {
  theme = resolve()
  const root = document.documentElement
  root.dataset.theme = theme
  root.style.colorScheme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', header ?? BG[theme])
  const tg = tgApp()
  try {
    tg?.setHeaderColor?.(header ?? BG[theme])
    tg?.setBackgroundColor?.(BG[theme])
  } catch {
    /* old Telegram clients */
  }
  listeners.forEach((l) => l())
}

export function initTheme() {
  apply()
  media.addEventListener('change', () => pref === 'auto' && apply())
  tgApp()?.onEvent?.('themeChanged', () => pref === 'auto' && apply())
}

/** Color for the Telegram header and browser bar while a screen is shown; null restores the page color. */
export function setHeaderColor(color: string | null) {
  header = color
  apply()
}

export function setThemePref(next: ThemePref) {
  pref = next
  if (next === 'auto') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, next)
  apply()
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
export const useTheme = () => useSyncExternalStore(subscribe, () => theme)
export const useThemePref = () => useSyncExternalStore(subscribe, () => pref)
export const currentTheme = () => theme
