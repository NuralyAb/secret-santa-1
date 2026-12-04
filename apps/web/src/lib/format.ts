const CURRENCY: Record<string, string> = { KZT: '₸', RUB: '₽', USD: '$', EUR: '€' }

export function money(value: number, currency = 'KZT'): string {
  const n = new Intl.NumberFormat('ru-RU').format(value)
  return `${n} ${CURRENCY[currency] ?? currency}`
}

export function budget(min: number, max: number, currency: string): string {
  if (min === max) return money(max, currency)
  return `${new Intl.NumberFormat('ru-RU').format(min)} - ${money(max, currency)}`
}

export function date(iso: string): string {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(new Date(iso))
}

export function dateTime(iso: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

export function time(iso: string): string {
  return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

export function daysUntil(iso: string): number {
  const ms = new Date(iso).getTime() - Date.now()
  return Math.max(0, Math.ceil(ms / 86_400_000))
}

/** value for <input type="datetime-local"> */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
