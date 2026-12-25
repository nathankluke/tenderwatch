'use client'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import ScoreBadge from '@/components/ui/ScoreBadge'
import type { Profile, RankedTender } from '@/lib/api'
import { hasChangeOrders, priorityOf } from '@/lib/focus'
import Facts from './Facts'
import RatingButtons, { type RateHandler } from './RatingButtons'

/** TED titles read "country – category – actual title". */
export const shortTitle = (title: string) => title.split(' – ').slice(2).join(' – ') || title

export default function TenderRow({
  tender,
  profile,
  selected,
  onRate,
  onWork,
}: {
  tender: RankedTender
  profile: Profile
  selected: boolean
  onRate: RateHandler
  onWork: (tender: RankedTender) => void
}) {
  const locale = useLocale()
  const de = locale === 'de'
  const partialScope = priorityOf(tender, profile) === 0 && hasChangeOrders(tender)

  return (
    <article className={`bg-white rounded-xl border p-4 ${selected ? 'border-blue-400 ring-1 ring-blue-400' : 'border-gray-100'}`}>
      <div className="flex gap-4">
        <ScoreBadge score={tender.score} />
        <div className="flex-1 min-w-0 space-y-2.5">
          <div>
            <Link
              href={`/${locale}/tenders/${tender.id}`}
              className="font-semibold text-sm text-gray-900 hover:text-blue-600 break-words"
            >
              {shortTitle(tender.title)}
            </Link>
            {tender.reason && <p className="text-xs text-gray-600 mt-0.5">{tender.reason}</p>}
            {partialScope && (
              <p className="text-xs text-violet-700 mt-0.5">
                {de ? 'Region pausiert: Teilumfang remote prüfen' : 'Region paused: check a remote partial scope'}
              </p>
            )}
          </div>
          <Facts client={tender.client} facts={tender.facts} analysis={tender.analysis} />
          <RatingButtons tender={tender} onRate={onRate} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
            {tender.deadline && (
              <span>
                {de ? 'Frist' : 'Deadline'}: {new Date(tender.deadline).toLocaleDateString(de ? 'de-DE' : 'en-GB')}
              </span>
            )}
            {tender.url && (
              <a href={tender.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                {de ? 'Bekanntmachung auf TED' : 'Notice on TED'}
              </a>
            )}
            {tender.status === 'working_on' || tender.status === 'bid' || tender.status === 'no_bid' ? (
              <span>{de ? 'In „Meine Projekte“' : 'In “My projects”'}</span>
            ) : (
              <button onClick={() => onWork(tender)} className="text-blue-600 hover:underline">
                {de ? 'Bearbeitung starten' : 'Start working on it'}
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  )
}
