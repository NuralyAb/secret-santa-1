import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Spinner } from '../components/ui'
import { useAuth } from '../lib/auth'
import { RETURN_KEY } from '../features/profile/quizStore'

// Guest goes to login and comes back to the page they opened.
export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner />
  if (!me) {
    localStorage.setItem(RETURN_KEY, location.pathname + location.search)
    return <Navigate to="/login" replace />
  }
  return <>{children}</>
}
