import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './styles/index.css'
import App from './app/App'
import { AuthProvider } from './lib/auth'
import { initTelegram } from './lib/telegram'
import { initTheme } from './lib/theme'
import { currentLang, fallbackToSource, loadLang } from './lib/i18n'
import { reloadForNewVersion } from './app/LoadErrorBoundary'

// a chunk of the previous build is gone after a deploy: reload once into the new one
window.addEventListener('vite:preloadError', (e) => {
  if (reloadForNewVersion()) e.preventDefault()
})

initTelegram()
initTheme()

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 5_000 } },
})

// first paint already in the user's language; if its dictionary fails, show Russian and keep the app usable
loadLang(currentLang()).catch(fallbackToSource).finally(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
))
