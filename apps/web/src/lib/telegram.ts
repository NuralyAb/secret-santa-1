type TgWebApp = {
  initData: string
  initDataUnsafe: { start_param?: string }
  colorScheme: 'light' | 'dark'
  ready: () => void
  expand: () => void
  openLink: (url: string) => void
  openTelegramLink: (url: string) => void
  showAlert?: (message: string) => void
  HapticFeedback?: { notificationOccurred: (t: 'success' | 'error' | 'warning') => void }
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp }
  }
}

export const tg: TgWebApp | null = (() => {
  const app = window.Telegram?.WebApp
  return app && app.initData ? app : null
})()

export const isTelegram = tg !== null

export function initTelegram() {
  if (!tg) return
  tg.ready()
  tg.expand()
  document.documentElement.dataset.tg = '1'
}

/** Native alert inside Telegram, browser alert elsewhere. For rare failures only. */
export function showAlert(message: string) {
  if (tg?.showAlert) tg.showAlert(message)
  else window.alert(message)
}

export function haptic(kind: 'success' | 'error' | 'warning') {
  tg?.HapticFeedback?.notificationOccurred(kind)
}

export function shareInvite(url: string, text: string) {
  if (tg) {
    tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`)
    return
  }
  if (navigator.share) {
    navigator.share({ url, text }).catch(() => undefined)
    return
  }
  navigator.clipboard?.writeText(url)
}
