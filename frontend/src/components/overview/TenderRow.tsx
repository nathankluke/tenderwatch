'use client'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import Deadline from '@/components/ui/Deadline'
import ScoreBadge from '@/components/ui/ScoreBadge'
import type { Profile, RankedTender } from '@/lib/api'
import { departmentFit, fitLevel, hasChangeOrders } from '@/lib/focus'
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
  const partialScope = !profile.departments.length && fitLevel(tender, profile) === 0 && hasChangeOrders(tender)
  const departments = profile.departments
    .map(d => ({ ...d, fit: departmentFit(tender, d) }))
    .filter(d => d.fit > 0)
    .sort((a, b) => b.fit - a.fit)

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
            {departments.length > 0 && (
              <p className="flex flex-wrap gap-1.5 mt-1">
                {departments.map(d => (
                  <span
                    key={d.id}
                    className={`text-xs px-2 py-0.5 rounded font-medium
                      ${d.fit === 2 ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-600'}`}
                  >
                    {d.name}{d.fit === 1 && (de ? ' (nur Teilleistung)' : ' (partial scope)')}
                  </span>
                ))}
              </p>
            )}
            {tender.summary && <p className="text-sm text-gray-600 mt-1">{tender.summary}</p>}
            {partialScope && (
              <p className="text-xs text-violet-700 mt-0.5">
                {de ? 'Region pausiert: Teilumfang remote prüfen' : 'Region paused: check a remote partial scope'}
              </p>
            )}
          </div>
          <Deadline deadline={tender.deadline} phase={tender.facts.phase} />
          <Facts client={tender.client} facts={tender.facts} analysis={tender.analysis} />
          <RatingButtons tender={tender} onRate={onRate} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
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
          {tender.reason && (
            <details className="text-xs text-gray-500">
              <summary className="cursor-pointer hover:text-gray-900">{de ? 'Warum diese Note?' : 'Why this score?'}</summary>
              <p className="mt-1">{tender.reason}</p>
            </details>
          )}
        </div>
      </div>
    </article>
  )
}
