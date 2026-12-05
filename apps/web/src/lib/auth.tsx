import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { api, tokenStore } from '../api/client'
import type { Me, TokenOut } from '../api/types'
import { tg } from './telegram'
import { QUIZ_KEY } from '../features/profile/quizStore'
import { currentLang } from './i18n'

type AuthState = {
  me: Me | null
  loading: boolean
  signIn: (t: TokenOut) => Promise<void>
  signOut: () => Promise<void>
  refresh: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

async function syncPendingQuiz() {
  const raw = localStorage.getItem(QUIZ_KEY)
  if (!raw) return
  try {
    await api('/me/gift-profile', { method: 'PUT', body: { answers: JSON.parse(raw), visible_to_santa: true } })
    localStorage.removeItem(QUIZ_KEY)
  } catch {
    // keep it for the next try
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) {
      setMe(null)
      return
    }
    try {
      let m = await api<Me>('/me')
      if (m.locale !== currentLang()) {
        // the device language wins; the server needs it for notifications and quick questions
        m = await api<Me>('/me', { method: 'PATCH', body: { locale: currentLang() } }).catch(() => m)
      }
      setMe(m)
    } catch {
      tokenStore.clear()
      setMe(null)
    }
  }, [])

  const signIn = useCallback(
    async (t: TokenOut) => {
      tokenStore.set(t.token)
      await syncPendingQuiz()
      await refresh()
    },
    [refresh],
  )

  const signOut = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
    tokenStore.clear()
    setMe(null)
  }, [])

  useEffect(() => {
    ;(async () => {
      if (!tokenStore.get() && tg) {
        try {
          const t = await api<TokenOut>('/auth/telegram', { body: { init_data: tg.initData } })
          tokenStore.set(t.token)
        } catch {
          // fall back to email login
        }
      }
      if (tokenStore.get()) await syncPendingQuiz()
      await refresh()
      setLoading(false)
    })()
  }, [refresh])

  return <Ctx.Provider value={{ me, loading, signIn, signOut, refresh }}>{children}</Ctx.Provider>
}

export function useAuth(): AuthState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth outside AuthProvider')
  return v
}
