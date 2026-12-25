'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import type { RankedTender, Rating } from '@/lib/api'
import { RATINGS } from '@/lib/focus'

const ACTIVE: Record<Rating, string> = {
  passt: 'bg-green-100 text-green-800 border-green-200',
  spaeter: 'bg-amber-100 text-amber-800 border-amber-200',
  passt_nicht: 'bg-gray-200 text-gray-800 border-gray-300',
}

export type RateHandler = (tender: RankedTender, rating: Rating | null, note?: string) => Promise<void>

export default function RatingButtons({ tender, onRate }: { tender: RankedTender; onRate: RateHandler }) {
  const de = useLocale() === 'de'
  const [note, setNote] = useState(tender.note ?? '')
  const [error, setError] = useState(false)

  const rate = async (rating: Rating | null) => {
    setError(false)
    try {
      await onRate(tender, rating, note.trim() || undefined)
    } catch {
      setError(true)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {RATINGS.map(r => (
          <button
            key={r.id}
            aria-pressed={tender.rating === r.id}
            onClick={() => rate(tender.rating === r.id ? null : r.id)}
            className={`text-xs px-3 py-1 rounded-lg border font-medium transition-colors
              ${tender.rating === r.id ? ACTIVE[r.id] : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
          >
            {r[de ? 'de' : 'en']}
          </button>
        ))}
        {error && (
          <span className="text-xs text-red-600" role="alert">
            {de ? 'Nicht gespeichert. Bitte noch einmal versuchen.' : 'Not saved. Please try again.'}
          </span>
        )}
      </div>
      {tender.rating && (
        <form
          onSubmit={e => { e.preventDefault(); rate(tender.rating) }}
          className="flex gap-1.5"
        >
          <input
            value={note}
            maxLength={1000}
            onChange={e => setNote(e.target.value)}
            aria-label={de ? 'Anmerkung' : 'Note'}
            placeholder={de ? 'Warum? Zum Beispiel: nur der Nachtragsteil, remote' : 'Why? For example: only the change-order part, remote'}
            className="flex-1 min-w-0 text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {note.trim() !== (tender.note ?? '') && (
            <button className="text-xs px-3 rounded-lg bg-blue-600 text-white font-medium">
              {de ? 'Speichern' : 'Save'}
            </button>
          )}
        </form>
      )}
    </div>
  )
}
