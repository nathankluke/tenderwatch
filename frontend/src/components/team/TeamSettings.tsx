'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import { api, ApiError, type Member, type Team } from '@/lib/api'

const input = 'text-sm border border-gray-200 rounded-lg px-3 py-2 min-w-0 flex-1 focus:outline-none focus:ring-2 focus:ring-blue-500'

export default function TeamSettings({ profileId, profileName }: { profileId: string; profileName: string }) {
  const locale = useLocale()
  const de = locale === 'de'
  const [team, setTeam] = useState<Team | null>(null)
  const [myName, setMyName] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [link, setLink] = useState<{ name: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const data = await api.team.get(profileId)
    setTeam(data)
    setMyName(data.members.find(m => m.me)?.name ?? '')
  }, [profileId])

  const failed = de ? 'Das hat nicht geklappt. Bitte noch einmal versuchen.' : 'That did not work. Please try again.'
  const run = async (action: () => Promise<unknown>) => {
    setError('')
    try {
      await action()
      await load()
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409
        ? (de ? 'Diese Person ist schon im Team.' : 'This person is already on the team.')
        : failed)
    }
  }

  useEffect(() => { load().catch(() => setError(failed)) }, [load, failed])

  const invite = () => run(async () => {
    const { token } = await api.team.invite(profileId, { name: name.trim(), email: email.trim() })
    // Behind the # the token stays in the browser and out of server logs
    setLink({ name: name.trim(), url: `${location.origin}/${locale}/invite#${token}` })
    setCopied(false)
    setName('')
    setEmail('')
  })

  const remove = (m: Member) => {
    if (confirm(de ? `${m.name} aus dem Team entfernen? Zuordnungen und Zustimmungen gehen verloren.` : `Remove ${m.name} from the team? Assignments and votes are lost.`)) {
      run(() => api.team.remove(profileId, m.user_id))
    }
  }

  const savedName = team?.members.find(m => m.me)?.name
  const owner = team?.role === 'owner'

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-gray-700">{de ? 'Team' : 'Team'}: {profileName}</h2>
        <p className="text-xs text-gray-500 mt-1">
          {de
            ? 'Alle im Team sehen und bearbeiten dieselben Ausschreibungen, Projekte und Abteilungen.'
            : 'Everyone on the team sees and edits the same tenders, projects and departments.'}
        </p>
      </div>

      <ul className="space-y-2 text-sm">
        {team?.members.map(m => (
          <li key={m.user_id} className="flex flex-wrap items-center gap-2">
            {m.me ? (
              <form
                onSubmit={e => { e.preventDefault(); run(() => api.team.renameMe(profileId, myName.trim())) }}
                className="flex gap-2"
              >
                <input
                  value={myName} maxLength={80} required aria-label={de ? 'Dein Name' : 'Your name'}
                  onChange={e => setMyName(e.target.value)} className={`${input} w-44`}
                />
                {myName.trim() && myName.trim() !== savedName && (
                  <button className="text-xs px-3 rounded-lg bg-blue-600 text-white font-medium">{de ? 'Speichern' : 'Save'}</button>
                )}
              </form>
            ) : <span className="font-medium text-gray-900">{m.name}</span>}
            <span className="text-xs text-gray-500">
              {m.email}{m.role === 'owner' && (de ? ' · Inhaber' : ' · Owner')}{m.me && (de ? ' · du' : ' · you')}
            </span>
            {owner && !m.me && (
              <button onClick={() => remove(m)} className="ml-auto text-xs text-gray-500 hover:text-red-600">
                {de ? 'Entfernen' : 'Remove'}
              </button>
            )}
          </li>
        ))}
        {team?.invites.map(i => (
          <li key={i.id} className="flex flex-wrap items-center gap-2">
            <span className="text-gray-600">{i.name}</span>
            <span className="text-xs text-gray-500">
              {i.email} · {de ? 'eingeladen, gültig bis' : 'invited, valid until'} {new Date(i.expires_at).toLocaleDateString(de ? 'de-DE' : 'en-GB')}
            </span>
            <button
              onClick={() => { setLink(null); run(() => api.team.withdrawInvite(profileId, i.id)) }}
              className="ml-auto text-xs text-gray-500 hover:text-red-600"
            >
              {de ? 'Zurückziehen' : 'Withdraw'}
            </button>
          </li>
        ))}
      </ul>

      {owner && (
        <form onSubmit={e => { e.preventDefault(); invite() }} className="flex flex-wrap gap-2 pt-3 border-t border-gray-100">
          <input value={name} onChange={e => setName(e.target.value)} required maxLength={80} placeholder={de ? 'Name' : 'Name'} aria-label={de ? 'Name' : 'Name'} className={input} />
          <input value={email} onChange={e => setEmail(e.target.value)} required type="email" placeholder={de ? 'E-Mail' : 'Email'} aria-label={de ? 'E-Mail' : 'Email'} className={input} />
          <button className="text-sm px-4 py-2 rounded-lg bg-blue-600 text-white font-medium">
            {de ? 'Einladungslink erstellen' : 'Create invitation link'}
          </button>
        </form>
      )}

      {link && (
        <div className="bg-blue-50 rounded-lg p-3 space-y-2" role="status">
          <p className="text-xs text-gray-700">
            {de
              ? `Schicke diesen Link nur an ${link.name}. Er gilt 7 Tage, funktioniert einmal und wird nur jetzt angezeigt.`
              : `Send this link only to ${link.name}. It is valid for 7 days, works once and is shown only now.`}
          </p>
          <div className="flex gap-2">
            <input readOnly value={link.url} onFocus={e => e.target.select()} aria-label={de ? 'Einladungslink' : 'Invitation link'} className={`${input} bg-white`} />
            <button
              onClick={() => navigator.clipboard.writeText(link.url).then(() => setCopied(true)).catch(() => {})}
              className="text-xs px-3 rounded-lg border border-gray-200 bg-white font-medium text-gray-700"
            >
              {copied ? (de ? 'Kopiert' : 'Copied') : (de ? 'Kopieren' : 'Copy')}
            </button>
          </div>
        </div>
      )}
      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
    </div>
  )
}
