import { Component, lazy, Suspense, useState, type ReactNode } from 'react'
import { signOut, takeLoginError, useSession } from './auth'
import { LoginScreen } from './LoginScreen'
import { supabase } from './supabase'

// Mapa (MapLibre, dlaždice Mapy.com) sa načíta až po prihlásení.
const App = lazy(() => import('./App').then((m) => ({ default: m.App })))

// Bez tohto by chyba pri načítaní alebo vytvorení mapy skončila prázdnou bielou stránkou.
class MapErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="error">
        <p>Mapu sa nepodarilo načítať. Skús obnoviť stránku.</p>
        <p>
          <code>{String(this.state.error.message || this.state.error)}</code>
        </p>
      </div>
    )
  }
}

export function AuthGate() {
  const session = useSession()
  const [loginFailed] = useState(takeLoginError)

  if (!supabase) {
    return (
      <div className="error">
        Chýba nastavenie Supabase. Doplň <code>VITE_SUPABASE_URL</code> a <code>VITE_SUPABASE_ANON_KEY</code> do{' '}
        <code>apps/web/.env.local</code> a reštartuj dev server.
      </div>
    )
  }
  if (session === undefined) return <div className="error">Overujem prihlásenie…</div>
  if (!session) return <LoginScreen failed={loginFailed} />

  return (
    <MapErrorBoundary>
      <Suspense fallback={<div className="error">Načítavam mapu…</div>}>
        <App userEmail={session.user.email ?? ''} onSignOut={signOut} />
      </Suspense>
    </MapErrorBoundary>
  )
}
