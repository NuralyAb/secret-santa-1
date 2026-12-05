import { Component } from 'react'
import type { ReactNode } from 'react'
import { tr } from '../lib/i18n'

// After a deploy the old hashed chunks are gone. A WebView that still runs the old
// index.html fails to import them; one reload brings the new version.
const RELOAD_KEY = 'sm_chunk_reload_at'
const RELOAD_COOLDOWN_MS = 30_000

function isLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error)
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(msg)
}

/** Reload once if a reload has not just been tried; otherwise let the user decide. */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
    if (Date.now() - last < RELOAD_COOLDOWN_MS) return false
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch {
    return false
  }
  window.location.reload()
  return true
}

type State = { failed: boolean }

/** Catches failed screen loads (lazy chunks) so the app never goes blank. */
export class LoadErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    if (isLoadError(error)) reloadForNewVersion()
    else console.error(error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="card center" style={{ marginTop: 24 }}>
        <h3>{tr('Не удалось загрузить страницу')}</h3>
        <p className="muted">{tr('Проверьте соединение и обновите страницу.')}</p>
        <button className="btn primary" onClick={() => window.location.reload()}>
          {tr('Обновить')}
        </button>
      </div>
    )
  }
}
