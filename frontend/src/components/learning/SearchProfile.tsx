'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import type { RateHandler } from '@/components/overview/RatingButtons'
import { api, type Profile, type RankedTender } from '@/lib/api'
import QuickStart from './QuickStart'

const ENOUGH_RATINGS = 15

export default function SearchProfile({
  profile,
  tenders,
  onSave,
  onRate,
}: {
  profile: Profile
  tenders: RankedTender[]
  onSave: (searchProfile: string) => Promise<void>
  onRate: RateHandler
}) {
  const de = useLocale() === 'de'
  const [text, setText] = useState(profile.search_profile)
  const [busy, setBusy] = useState<'learn' | 'save' | null>(null)
  const [message, setMessage] = useState('')
  const [rating, setRating] = useState(false)

  // "Later" is about timing, so it teaches nothing about fit
  const useful = tenders.filter(t => t.rating === 'passt' || t.rating === 'passt_nicht')
  const fresh = useful.filter(t => !profile.learned_at || (t.rated_at ?? '') > profile.learned_at)

  const learn = async () => {
    setBusy('learn')
    setMessage('')
    try {
      const { proposal } = await api.profiles.learn(profile.id)
      setText(proposal)
      setMessage(de ? 'Vorschlag erstellt. Bitte prüfen, bei Bedarf ändern und speichern.' : 'Proposal ready. Please review, edit if needed and save.')
    } catch {
      setMessage(de ? 'Der Vorschlag konnte nicht erstellt werden. Bitte später noch einmal versuchen.' : 'Could not create the proposal. Please try again later.')
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    setBusy('save')
    setMessage('')
    try {
      await onSave(text.trim())
      setMessage(de ? 'Gespeichert. Die besten 60 Ausschreibungen werden jetzt neu bewertet, das dauert etwa 3 Minuten. Danach bitte die Seite neu laden.' : 'Saved. The top 60 tenders are being re-scored, which takes about 3 minutes. Then please reload the page.')
    } catch {
      setMessage(de ? 'Nicht gespeichert. Bitte noch einmal versuchen.' : 'Not saved. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  if (rating) return <QuickStart tenders={tenders} onRate={onRate} onDone={() => setRating(false)} />

  return (
    <div className="space-y-4">
      <section className="bg-white rounded-xl border border-gray-100 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-gray-900">{de ? 'Bewertungen' : 'Ratings'}</h2>
        <p className="text-sm text-gray-600">
          {useful.length < ENOUGH_RATINGS
            ? (de
              ? `${useful.length} von ${ENOUGH_RATINGS} Bewertungen, ab denen das Lernen gut funktioniert. „Später“ zählt nicht mit.`
              : `${useful.length} of the ${ENOUGH_RATINGS} ratings that learning needs to work well. “Later” does not count.`)
            : (de
              ? `${useful.length} Bewertungen, davon ${fresh.length} neu seit der letzten Aktualisierung.`
              : `${useful.length} ratings, ${fresh.length} of them new since the last update.`)}
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setRating(true)} className="text-sm px-4 py-2 rounded-lg border border-gray-200 font-medium text-gray-700 hover:bg-gray-50">
            {de ? '20 verschiedene Ausschreibungen bewerten' : 'Rate 20 varied tenders'}
          </button>
          {useful.length > 0 && (
            <button
              onClick={learn}
              disabled={busy !== null}
              className="text-sm px-4 py-2 rounded-lg border border-gray-200 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {busy === 'learn'
                ? (de ? 'Claude schreibt...' : 'Claude is writing...')
                : (de ? 'Suchprofil aus Bewertungen vorschlagen' : 'Propose search profile from ratings')}
            </button>
          )}
        </div>
      </section>

      <section className="bg-white rounded-xl border border-gray-100 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-gray-900">{de ? 'Suchprofil' : 'Search profile'}</h2>
        <p className="text-sm text-gray-600">
          {de
            ? 'Danach ordnet Claude deine Ausschreibungen. Du kannst jeden Satz ändern.'
            : 'Claude ranks your tenders by this. You can change every sentence.'}
        </p>
        <textarea
          value={text}
          maxLength={4000}
          onChange={e => setText(e.target.value)}
          rows={14}
          aria-label={de ? 'Suchprofil' : 'Search profile'}
          placeholder={de
            ? 'Passt gut:\nBauüberwachung und Nachtragsmanagement für Autobahn, Bahn und Stromnetz\n\nPasst nicht:\nReine Planungsleistungen\n\nAusnahmen:\n'
            : 'Fits well:\nSite supervision and change-order management for motorways, rail and power grids\n\nDoes not fit:\nDesign-only contracts\n\nExceptions:\n'}
          className="w-full text-sm leading-relaxed border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={save}
            disabled={busy !== null || text.trim() === profile.search_profile}
            className="text-sm px-4 py-2 rounded-lg bg-blue-600 text-white font-medium disabled:opacity-40"
          >
            {de ? 'Speichern und neu bewerten' : 'Save and re-score'}
          </button>
          <p className="text-xs text-gray-600" role="status">{message}</p>
        </div>
      </section>
    </div>
  )
}
