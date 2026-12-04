import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Snow } from './components/Snow'
import { Spinner } from './components/ui'
import { useAuth } from './lib/auth'
import { RETURN_KEY } from './lib/quizStore'
import { tg } from './lib/telegram'
import { useLang } from './lib/i18n'
import Home from './pages/Home'
import Quiz from './pages/Quiz'
import Login from './pages/Login'
import Join from './pages/Join'
import NewGroup from './pages/NewGroup'
import GroupLayout from './pages/group/GroupLayout'
import Overview from './pages/group/Overview'
import Settings from './pages/group/Settings'
import Wishlist from './pages/group/Wishlist'
import RecipientPage from './pages/group/Recipient'
import Chat from './pages/group/Chat'
import Score from './pages/group/Score'
import Reveal from './pages/group/Reveal'
import Profile from './pages/Profile'
import Claim from './pages/Claim'

function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner />
  if (!me) {
    localStorage.setItem(RETURN_KEY, location.pathname + location.search)
    return <Navigate to="/login" replace />
  }
  return <>{children}</>
}

function TelegramStartParam() {
  const navigate = useNavigate()
  const done = useRef(false)
  useEffect(() => {
    const code = tg?.initDataUnsafe.start_param
    if (code && !done.current) {
      done.current = true
      navigate(`/join/${code}`, { replace: true })
    }
  }, [navigate])
  return null
}

export default function App() {
  const lang = useLang()
  return (
    <>
      <Snow />
      <TelegramStartParam />
      <div className="app" key={lang}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/quiz" element={<Quiz />} />
          <Route path="/login" element={<Login />} />
          <Route path="/join/:code" element={<Join />} />
          <Route path="/new" element={<RequireAuth><NewGroup /></RequireAuth>} />
          <Route path="/claim/:token" element={<RequireAuth><Claim /></RequireAuth>} />
          <Route path="/profile" element={<RequireAuth><Profile /></RequireAuth>} />
          <Route path="/g/:id" element={<RequireAuth><GroupLayout /></RequireAuth>}>
            <Route index element={<Overview />} />
            <Route path="settings" element={<Settings />} />
            <Route path="wishlist" element={<Wishlist />} />
            <Route path="recipient" element={<RecipientPage />} />
            <Route path="chat/:chat" element={<Chat />} />
            <Route path="score" element={<Score />} />
            <Route path="reveal" element={<Reveal />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </>
  )
}
