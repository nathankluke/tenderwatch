import { useLocale } from 'next-intl'
import type { TenderFacts } from '@/lib/api'

const PHASES: Record<NonNullable<TenderFacts['phase']>, { de: string; en: string }> = {
  angebot: { de: 'Angebotsphase', en: 'Tender phase' },
  teilnahme: { de: 'Präqualifikation (Teilnahmeantrag)', en: 'Prequalification (request to participate)' },
  interesse: { de: 'Interessensabfrage', en: 'Call for expressions of interest' },
  vorinformation: { de: 'Vorinformation, noch keine Bewerbung möglich', en: 'Prior information, no applications yet' },
}

/** The phase a tender is in, with the deadline that belongs to it below. */
export default function Deadline({ deadline, phase }: { deadline?: string; phase?: TenderFacts['phase'] }) {
  const de = useLocale() === 'de'
  return (
    <div className="text-xs">
      <p className={phase ? 'font-semibold text-gray-900' : 'text-gray-500'}>
        {phase ? PHASES[phase][de ? 'de' : 'en'] : (de ? 'Phase nicht angegeben' : 'Phase not stated')}
      </p>
      <p className="text-gray-600">
        {de ? 'Frist' : 'Deadline'}: {deadline
          ? new Date(deadline).toLocaleDateString(de ? 'de-DE' : 'en-GB')
          : (de ? 'nicht genannt' : 'not stated')}
      </p>
    </div>
  )
}
