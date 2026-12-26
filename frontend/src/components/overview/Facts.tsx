import { useLocale } from 'next-intl'
import type { TenderAnalysis, TenderFacts } from '@/lib/api'
import { PROJECT_TYPES, regionName, SCOPES } from '@/lib/focus'

/** The facts a go/no-go depends on. Values TED states come first, then what the text says. */
export default function Facts({
  client,
  facts = {},
  analysis,
}: {
  client?: string
  facts?: TenderFacts
  analysis?: TenderAnalysis | null
}) {
  const de = useLocale() === 'de'
  const lang = de ? 'de' : 'en'
  const dateLocale = de ? 'de-DE' : 'en-GB'

  const location = [facts.city, ...(facts.regions ?? []).map(r => regionName(r, de))].filter(Boolean)
  const start = facts.start
    ? new Date(facts.start).toLocaleDateString(dateLocale, { month: '2-digit', year: 'numeric' })
    : ''
  const duration = facts.months
    ? `${facts.months} ${de ? 'Monate' : 'months'}${start ? ` ${de ? 'ab' : 'from'} ${start}` : ''}`
    : analysis?.duration || (start && `${de ? 'ab' : 'from'} ${start}`)
  const value = facts.value
    ? facts.value.toLocaleString(dateLocale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
    : analysis?.value

  const rows: [string, string | undefined][] = [
    [de ? 'Auftraggeber' : 'Owner', client],
    [de ? 'Ort' : 'Location', [...new Set(location)].join(', ')],
    [de ? 'Projektart' : 'Project type', analysis ? PROJECT_TYPES[analysis.project_type][lang] : ''],
    [de ? 'Leistungen' : 'Scopes', analysis?.scopes.map(s => SCOPES[s][lang]).join(', ')],
    [de ? 'Laufzeit' : 'Duration', duration],
    [de ? 'Wert' : 'Value', value],
    [de ? 'Personal' : 'Staff', analysis?.effort],
    [de ? 'Arbeitsort' : 'Presence', {
      vor_ort: de ? 'vor Ort gefordert' : 'on site required',
      remote: de ? 'remote möglich' : 'remote possible',
      nicht_genannt: '',
    }[analysis?.presence ?? 'nicht_genannt']],
  ]

  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-x-6 gap-y-1 text-xs">
      {rows.map(([name, text]) => (
        <div key={name} className="flex gap-2 min-w-0">
          <dt className="text-gray-500 w-20 flex-shrink-0">{name}</dt>
          <dd className={text ? 'text-gray-900 min-w-0 break-words' : 'text-gray-400'}>
            {text || (de ? 'nicht genannt' : 'not stated')}
          </dd>
        </div>
      ))}
    </dl>
  )
}
