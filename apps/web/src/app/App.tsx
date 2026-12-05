import { Suspense, lazy, useEffect, useRef } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { Snow } from '../components/brand/Snow'
import { tg } from '../lib/telegram'
import { RequireAuth } from './RequireAuth'
import { LoadErrorBoundary } from './LoadErrorBoundary'
import { Spinner } from '../components/ui'
import { useLang } from '../lib/i18n'
import Home from '../pages/Home'

// Home is the entry screen and ships in the main bundle; every other screen loads on first visit.
const Quiz = lazy(() => import('../pages/Quiz'))
const Login = lazy(() => import('../pages/Login'))
const Join = lazy(() => import('../pages/Join'))
const NewGroup = lazy(() => import('../pages/NewGroup'))
const GroupLayout = lazy(() => import('../pages/group/GroupLayout'))
const Overview = lazy(() => import('../pages/group/Overview'))
const Settings = lazy(() => import('../pages/group/Settings'))
const Wishlist = lazy(() => import('../pages/group/Wishlist'))
const RecipientPage = lazy(() => import('../pages/group/Recipient'))
const Chat = lazy(() => import('../pages/group/Chat'))
const Score = lazy(() => import('../pages/group/Score'))
const Reveal = lazy(() => import('../pages/group/Reveal'))
const Profile = lazy(() => import('../pages/Profile'))
const Claim = lazy(() => import('../pages/Claim'))
const Anonymity = lazy(() => import('../pages/Anonymity'))
const Live = lazy(() => import('../pages/Live'))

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
        <LoadErrorBoundary>
        <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/quiz" element={<Quiz />} />
          <Route path="/login" element={<Login />} />
          <Route path="/join/:code" element={<Join />} />
          <Route path="/anonymity" element={<Anonymity />} />
          <Route path="/new" element={<RequireAuth><NewGroup /></RequireAuth>} />
          <Route path="/claim/:token" element={<RequireAuth><Claim /></RequireAuth>} />
          <Route path="/live/:id" element={<RequireAuth><Live /></RequireAuth>} />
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
        </Suspense>
        </LoadErrorBoundary>
      </div>
    </>
  )
}
