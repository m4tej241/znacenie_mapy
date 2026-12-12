import { useState } from 'react'
import { supabase } from './supabase'

// Testovacie prihlásenie jedným klikom. Zobrazuje sa iba pri `npm run dev:testdb`
// (podmienka je v LoginScreen) a iba proti lokálnej kópii Supabase.
// Heslo nie je tajné: platí len pre lokálnu kópiu v Dockeri.
const TEST_EMAIL = 'test@example.com'
const TEST_PASSWORD = 'test-heslo-123'

const isLocalDb = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(import.meta.env.VITE_SUPABASE_URL ?? '')

async function signInAsTestUser() {
  if (!supabase || !isLocalDb) throw new Error('Testovacie prihlásenie funguje len proti lokálnej kópii.')
  const credentials = { email: TEST_EMAIL, password: TEST_PASSWORD }
  const signIn = await supabase.auth.signInWithPassword(credentials)
  if (!signIn.error) return
  // Po `db reset` používateľ neexistuje: založí sa (lokálne sa nepotvrdzuje e-mail, relácia vznikne hneď).
  if (signIn.error.code !== 'invalid_credentials') throw signIn.error
  const signUp = await supabase.auth.signUp(credentials)
  if (signUp.error) throw signUp.error
}

export function TestLogin() {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  if (!isLocalDb) return null

  async function handleClick() {
    setPending(true)
    setError(null)
    try {
      await signInAsTestUser()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setPending(false)
    }
  }

  return (
    <>
      <button type="button" className="login__google" onClick={handleClick} disabled={pending}>
        {pending ? 'Prihlasujem…' : 'Prihlásiť ako testovací používateľ'}
      </button>
      <p className="login__text">Len v testovacom režime (lokálna databáza), účet {TEST_EMAIL}.</p>
      {error && (
        <p className="login__error" role="alert">
          Testovacie prihlásenie sa nepodarilo: {error}
        </p>
      )}
    </>
  )
}
