'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import Facts from '@/components/overview/Facts'
import type { RateHandler } from '@/components/overview/RatingButtons'
import { shortTitle } from '@/components/overview/TenderRow'
import ScoreBadge from '@/components/ui/ScoreBadge'
import type { RankedTender, Rating } from '@/lib/api'
import { RATINGS } from '@/lib/focus'

const SIZE = 20

/** Varied unrated tenders: the best of every project type, then the second best, and so on. */
function pickVaried(tenders: RankedTender[]): RankedTender[] {
  const byType = new Map<string, RankedTender[]>()
  for (const t of tenders) {
    if (t.rating || !t.analysis || t.score < 2) continue
    byType.set(t.analysis.project_type, [...(byType.get(t.analysis.project_type) ?? []), t])
  }
  const picked: RankedTender[] = []
  for (let i = 0; picked.length < SIZE && [...byType.values()].some(g => g.length > i); i++) {
    for (const group of byType.values()) if (group[i]) picked.push(group[i])
  }
  return picked.slice(0, SIZE)
}

export default function QuickStart({
  tenders,
  onRate,
  onDone,
}: {
  tenders: RankedTender[]
  onRate: RateHandler
  onDone: () => void
}) {
  const de = useLocale() === 'de'
  const [queue] = useState(() => pickVaried(tenders))
  const [index, setIndex] = useState(0)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const tender = queue[index]

  const next = () => {
    setNote('')
    setIndex(i => i + 1)
  }

  const rate = async (rating: Rating) => {
    setSaving(true)
    setError(false)
    try {
      await onRate(tender, rating, note.trim() || undefined)
      next()
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  if (!tender) {
    return (
      <div className="bg-white rounded-xl border border-gray-100 p-6 text-center space-y-3">
        <p className="text-sm text-gray-700">
          {queue.length === 0
            ? (de ? 'Gerade gibt es nichts mehr zu bewerten.' : 'There is nothing left to rate right now.')
            : (de ? 'Fertig. Lass jetzt dein Suchprofil daraus schreiben.' : 'Done. Now have your search profile written from it.')}
        </p>
        <button onClick={onDone} className="text-sm px-4 py-2 rounded-lg bg-blue-600 text-white font-medium">
          {de ? 'Zum Suchprofil' : 'To the search profile'}
        </button>
      </div>
    )
  }

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>{index + 1} {de ? 'von' : 'of'} {queue.length}</span>
        <button onClick={onDone} className="hover:text-gray-900">{de ? 'Beenden' : 'Stop'}</button>
      </div>
      <div className="flex gap-4">
        <ScoreBadge score={tender.score} />
        <div className="min-w-0 space-y-3">
          <h3 className="font-semibold text-gray-900 text-sm break-words">{shortTitle(tender.title)}</h3>
          {tender.summary && <p className="text-sm text-gray-600">{tender.summary}</p>}
          <Facts client={tender.client} facts={tender.facts} analysis={tender.analysis} />
        </div>
      </div>
      <input
        value={note}
        maxLength={1000}
        onChange={e => setNote(e.target.value)}
        aria-label={de ? 'Anmerkung' : 'Note'}
        placeholder={de ? 'Warum? (freiwillig, hilft beim Lernen am meisten)' : 'Why? (optional, helps learning the most)'}
        className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <div className="flex flex-wrap items-center gap-2">
        {RATINGS.map(r => (
          <button
            key={r.id}
            disabled={saving}
            onClick={() => rate(r.id)}
            className="text-sm px-4 py-2 rounded-lg border border-gray-200 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {r[de ? 'de' : 'en']}
          </button>
        ))}
        <button onClick={next} disabled={saving} className="ml-auto text-xs text-gray-500 hover:text-gray-900">
          {de ? 'Überspringen' : 'Skip'}
        </button>
      </div>
      {error && (
        <p className="text-xs text-red-600" role="alert">
          {de ? 'Nicht gespeichert. Bitte noch einmal versuchen.' : 'Not saved. Please try again.'}
        </p>
      )}
    </div>
  )
}
