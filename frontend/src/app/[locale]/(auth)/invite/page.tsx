'use client'

import { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import { api, ApiError } from '@/lib/api'
import { createClient } from '@/lib/supabase/client'

const MIN_PASSWORD = 8
const input = `w-full px-3 py-2 border border-gray-300 rounded-lg text-sm
  focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent`

export default function InvitePage() {
  const locale = useLocale()
  const de = locale === 'de'
  const [token, setToken] = useState('')
  const [invite, setInvite] = useState<{ email: string; profile_name: string } | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const value = location.hash.slice(1)
    setToken(value)
    api.invites.info(value)
      .then(i => { setInvite(i); setName(i.name) })
      .catch(() => setInvalid(true))
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!invite) return
    setBusy(true)
    setError('')
    try {
      let hasAccount = false
      try {
        await api.invites.accept({ token, name: name.trim(), password })
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 409)) throw e
        hasAccount = true
      }
      const { error: signInError } = await createClient().auth.signInWithPassword({ email: invite.email, password })
      if (signInError) {
        setError(de
          ? 'Für diese E-Mail gibt es schon ein Konto. Bitte gib das Passwort dieses Kontos ein.'
          : 'There is already an account for this email. Please enter its password.')
        setBusy(false)
        return
      }
      if (hasAccount) await api.invites.join(token)
      // A full page load, so the new session and profile are picked up everywhere
      location.href = `/${locale}/dashboard`
    } catch (e) {
      setError(e instanceof ApiError && e.status === 422
        ? (de ? 'Das Passwort ist zu schwach. Bitte wähle ein längeres.' : 'The password is too weak. Please choose a longer one.')
        : (de ? 'Das hat nicht geklappt. Bitte noch einmal versuchen.' : 'That did not work. Please try again.'))
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-sm border border-gray-100 p-8 space-y-4">
        <h1 className="text-lg font-semibold text-gray-900">TenderWatch</h1>
        {invalid && (
          <p className="text-sm text-gray-700">
            {de
              ? 'Diese Einladung ist abgelaufen oder wurde schon benutzt. Bitte lass dir einen neuen Link schicken.'
              : 'This invitation has expired or was already used. Please ask for a new link.'}
          </p>
        )}
        {!invalid && !invite && <p className="text-sm text-gray-500">{de ? 'Laden...' : 'Loading...'}</p>}
        {invite && (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-gray-700">
              {de ? 'Du wurdest in das Team' : 'You were invited to the team'} <strong>{invite.profile_name}</strong>{de && ' eingeladen'}.
              <br />{invite.email}
            </p>
            <input type="hidden" name="username" autoComplete="username" value={invite.email} readOnly />
            <label className="block text-sm font-medium text-gray-700 space-y-1">
              <span>{de ? 'Dein Name' : 'Your name'}</span>
              <input value={name} onChange={e => setName(e.target.value)} required maxLength={80} className={input} />
            </label>
            <label className="block text-sm font-medium text-gray-700 space-y-1">
              <span>{de ? `Passwort (mindestens ${MIN_PASSWORD} Zeichen)` : `Password (at least ${MIN_PASSWORD} characters)`}</span>
              <input
                type="password" autoComplete="new-password" value={password} required minLength={MIN_PASSWORD} maxLength={72}
                onChange={e => setPassword(e.target.value)} className={input}
              />
            </label>
            {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2" role="alert">{error}</p>}
            <button
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold text-white disabled:opacity-60"
              style={{ background: 'var(--navy)' }}
            >
              {busy ? '...' : (de ? 'Einladung annehmen' : 'Accept invitation')}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
