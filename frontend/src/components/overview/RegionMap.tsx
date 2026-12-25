'use client'

import type { KeyboardEvent } from 'react'
import { useLocale } from 'next-intl'
import type { Priority, RankedTender } from '@/lib/api'
import { ABROAD, PRIORITY_LABELS, statesOf } from '@/lib/focus'
import { STATES } from '@/lib/states'

const FILL = ['var(--map-paused)', 'var(--map-normal)', 'var(--map-preferred)']
const TEXT = ['var(--map-paused-text)', 'var(--map-normal-text)', 'var(--map-preferred-text)']

export default function RegionMap({
  tenders,
  priorities,
  onChange,
}: {
  tenders: RankedTender[]
  priorities: Record<string, Priority>
  onChange: (priorities: Record<string, Priority>) => void
}) {
  const de = useLocale() === 'de'
  const label = (p: Priority) => PRIORITY_LABELS[p][de ? 'de' : 'en']
  const priority = (region: string) => priorities[region] ?? 1
  const count = (region: string) => tenders.filter(t => t.facts.regions?.includes(region)).length

  const cycle = (region: string) =>
    onChange({ ...priorities, [region]: ((priority(region) + 1) % 3) as Priority })

  const setCountry = (country: string, value: Priority) =>
    onChange({ ...priorities, ...Object.fromEntries(statesOf(country).map(s => [s, value])) })

  const onKey = (region: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      cycle(region)
    }
  }

  const countryButton = (country: string, name: string) => {
    const paused = statesOf(country).every(s => priority(s) === 0)
    return (
      <button
        onClick={() => setCountry(country, paused ? 1 : 0)}
        className="text-xs px-2.5 py-1 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50"
      >
        {name} {paused ? (de ? 'wieder zeigen' : 'show again') : (de ? 'pausieren' : 'pause')}
      </button>
    )
  }

  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4">
      <h2 className="text-sm font-semibold text-gray-900">{de ? 'Regionen' : 'Regions'}</h2>
      <p className="text-xs text-gray-500 mb-2">
        {de ? 'Klick auf ein Land wechselt die Stufe.' : 'Click a state to change its level.'}
      </p>
      <svg viewBox="0 0 356 420" className="w-full max-h-[380px]">
        {Object.entries(STATES).map(([id, s]) => (
          <path
            key={id}
            d={s.path}
            fill={FILL[priority(id)]}
            stroke="var(--map-line)"
            strokeWidth={1.5}
            role="button"
            tabIndex={0}
            aria-label={`${s.name}, ${label(priority(id))}, ${count(id)}`}
            onClick={() => cycle(id)}
            onKeyDown={onKey(id)}
            className="cursor-pointer hover:opacity-80 focus:outline-none focus-visible:stroke-gray-900"
          >
            <title>{`${s.name}: ${label(priority(id))}`}</title>
          </path>
        ))}
        {Object.entries(STATES).map(([id, s]) => (
          <text
            key={id} x={s.x} y={s.y + 4} textAnchor="middle" fontSize={12}
            fill={TEXT[priority(id)]} pointerEvents="none"
          >
            {count(id) || ''}
          </text>
        ))}
      </svg>
      <div className="flex flex-wrap gap-3 text-xs text-gray-600 my-2">
        {[2, 1, 0].map(p => (
          <span key={p} className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded" style={{ background: FILL[p] }} />
            {label(p as Priority)}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {countryButton('DE', de ? 'Deutschland' : 'Germany')}
        {countryButton('AT', de ? 'Österreich' : 'Austria')}
        {count(ABROAD) > 0 && countryButton(ABROAD, de ? 'Andere Länder' : 'Other countries')}
      </div>
    </section>
  )
}
