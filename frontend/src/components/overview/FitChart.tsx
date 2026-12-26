'use client'

import type { KeyboardEvent } from 'react'
import { useLocale } from 'next-intl'
import type { RankedTender } from '@/lib/api'
import { FIT_LABELS, fitLevel, hasChangeOrders, PRIORITY_LABELS } from '@/lib/focus'
import type { Profile } from '@/lib/api'

const MIN_SCORE = 3
const COLUMN = 98
const PER_ROW = 9
const y = (rank: number) => 290 - (rank - MIN_SCORE * 10) * 3.8

/** Score against fit with the departments or region priority: the further up and right, the better the match. */
export default function FitChart({
  tenders,
  profile,
  visibleIds,
  selectedId,
  onSelect,
}: {
  tenders: RankedTender[]
  profile: Profile
  visibleIds: Set<string>
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const de = useLocale() === 'de'
  const shown = tenders.filter(t => t.score >= MIN_SCORE)

  // Dots with about the same score sit side by side, starting in the middle of the column
  const taken: Record<string, number> = {}
  const dots = shown.map(t => {
    const column = fitLevel(t, profile)
    const row = Math.round(t.rank / 3)
    const key = `${column}-${row}`
    const n = (taken[key] = (taken[key] ?? 0) + 1)
    const side = n % 2 ? 1 : -1
    const offset = side * Math.floor((((n - 1) % PER_ROW) + 1) / 2) * 10
    return { t, cx: 28 + column * COLUMN + COLUMN / 2 + offset, cy: y(row * 3) + Math.floor((n - 1) / PER_ROW) * 4 }
  })

  const onKey = (id: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(id)
    }
  }

  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4">
      <h2 className="text-sm font-semibold text-gray-900">
        {de ? 'Wo liegen meine Chancen?' : 'Where are my opportunities?'}
      </h2>
      <p className="text-xs text-gray-500 mb-2">
        {de
          ? 'Je weiter oben und rechts, desto besser. Blasse Punkte sind gerade ausgeblendet.'
          : 'Higher and further right is better. Faded dots are hidden right now.'}
      </p>
      <svg viewBox="0 0 326 330" className="w-full">
        {[0, 1, 2].map(p => (
          <g key={p}>
            <rect x={30 + p * COLUMN} y={12} width={COLUMN - 4} height={300} rx={6} fill="var(--chart-area)" />
            <text x={28 + p * COLUMN + COLUMN / 2} y={326} textAnchor="middle" fontSize={11} fill="var(--chart-text)">
              {(profile.departments.length ? FIT_LABELS : PRIORITY_LABELS)[p][de ? 'de' : 'en']}
            </text>
          </g>
        ))}
        {[4, 6, 8, 10].map(s => (
          <text key={s} x={22} y={y(s * 10) + 4} textAnchor="end" fontSize={11} fill="var(--chart-text)">{s}</text>
        ))}
        {dots.map(({ t, cx, cy }) => (
          <circle
            key={t.id}
            cx={cx}
            cy={cy}
            r={t.id === selectedId ? 7 : 4.5}
            fill={hasChangeOrders(t) ? 'var(--chart-orders)' : 'var(--chart-other)'}
            fillOpacity={visibleIds.has(t.id) ? 0.9 : 0.18}
            stroke={t.id === selectedId ? 'var(--chart-selected)' : 'none'}
            strokeWidth={2}
            role="button"
            tabIndex={0}
            aria-label={`${t.title}, Score ${t.score}`}
            onClick={() => onSelect(t.id)}
            onKeyDown={onKey(t.id)}
            className="cursor-pointer focus:outline-none focus-visible:stroke-gray-900"
          >
            <title>{t.title}</title>
          </circle>
        ))}
      </svg>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600 mt-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-violet-600" />
          {de ? 'mit Nachtrags-/Vertragsmanagement' : 'with change orders / contracts'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-teal-600" />
          {de ? 'andere Leistungen' : 'other scopes'}
        </span>
        <span>{tenders.length - shown.length} {de ? `unter Score ${MIN_SCORE} nicht gezeigt` : `below score ${MIN_SCORE} not shown`}</span>
      </div>
    </section>
  )
}
