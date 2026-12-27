'use client'

import { useMemo, useState } from 'react'
import { useLocale } from 'next-intl'
import { api, ApiError, type Profile, type RankedTender } from '@/lib/api'
import { departmentRegions, fitLevel, isVisible, PROJECT_TYPES, REACH_LABELS, sortValue, type View, VIEWS } from '@/lib/focus'
import FitChart from './FitChart'
import type { RateHandler } from './RatingButtons'
import RegionMap from './RegionMap'
import TenderRow from './TenderRow'

const PAGE_SIZE = 20
const HIT_RATE_SIZE = 10

export default function Overview({
  profile: wholeProfile,
  tenders,
  onProfileChange,
  onEditDepartments,
  onRate,
  onWork,
}: {
  profile: Profile
  tenders: RankedTender[]
  onProfileChange: (changes: Partial<Profile>) => void
  onEditDepartments: () => void
  onRate: RateHandler
  onWork: (tender: RankedTender) => void
}) {
  const de = useLocale() === 'de'
  const lang = de ? 'de' : 'en'
  const [view, setView] = useState<View>('exact')
  const [departmentId, setDepartmentId] = useState('')
  const [type, setType] = useState('')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [scanMessage, setScanMessage] = useState('')
  // Keep a tender in place after rating it, so a note can still be added
  const [justRated, setJustRated] = useState<Set<string>>(new Set())

  // Looking at one department means the others don't count
  const department = wholeProfile.departments.find(d => d.id === departmentId)
  const profile = useMemo(
    () => department ? { ...wholeProfile, departments: [department] } : wholeProfile,
    [wholeProfile, department],
  )
  const hasDepartments = profile.departments.length > 0

  const matches = useMemo(() => {
    const words = search.trim().toLowerCase()
    return tenders
      .filter(t => (!type || t.analysis?.project_type === type)
        && (!department || fitLevel(t, profile) > 0)
        && (!words || `${t.title} ${t.client} ${t.summary}`.toLowerCase().includes(words)))
      .sort((a, b) => sortValue(b, profile) - sortValue(a, profile))
  }, [tenders, profile, department, type, search])

  const visible = matches.filter(t => isVisible(t, profile, view))
  const visibleIds = new Set(visible.map(t => t.id))
  const selected = tenders.find(t => t.id === selectedId)
  const listed = matches.filter(t => (visibleIds.has(t.id) || justRated.has(t.id)) && t.id !== selectedId)

  const topRated = [...tenders]
    .sort((a, b) => sortValue(b, profile) - sortValue(a, profile))
    .slice(0, HIT_RATE_SIZE)
    .filter(t => t.rating === 'passt' || t.rating === 'passt_nicht')
  const hits = topRated.filter(t => t.rating === 'passt').length

  const changeView = (next: View) => {
    setView(next)
    setJustRated(new Set())
    setSelectedId(null)
    setLimit(PAGE_SIZE)
  }

  const rate: RateHandler = async (tender, rating, note) => {
    setJustRated(prev => new Set(prev).add(tender.id))
    await onRate(tender, rating, note)
  }

  const scan = async () => {
    try {
      await api.dashboard.scan(profile.id)
      setScanMessage(de ? 'Scan gestartet. Ergebnisse erscheinen in ca. 10 Minuten.' : 'Scan started. Results appear in about 10 minutes.')
    } catch (e) {
      setScanMessage(e instanceof ApiError && e.status === 409
        ? (de ? 'Es wurde gerade schon ein Scan gestartet. Bitte in 10 Minuten noch einmal versuchen.' : 'A scan was started just now. Please try again in 10 minutes.')
        : (de ? 'Scan konnte nicht gestartet werden.' : 'Could not start the scan.'))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex bg-gray-200/70 rounded-lg p-0.5">
          {VIEWS.map(v => (
            <button
              key={v.id}
              aria-pressed={view === v.id}
              onClick={() => changeView(v.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors
                ${view === v.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
            >
              {v[lang]}
            </button>
          ))}
        </div>
        {wholeProfile.departments.length > 0 && (
          <select
            value={departmentId}
            onChange={e => setDepartmentId(e.target.value)}
            aria-label={de ? 'Abteilung' : 'Department'}
            className="text-xs border border-gray-200 bg-white rounded-lg px-2.5 py-2"
          >
            <option value="">{de ? 'Alle Abteilungen' : 'All departments'}</option>
            {wholeProfile.departments.map(d => (
              <option key={d.id} value={d.id}>
                {d.name} ({tenders.filter(t => isVisible(t, { ...wholeProfile, departments: [d] }, 'exact')).length})
              </option>
            ))}
          </select>
        )}
        <select
          value={type}
          onChange={e => setType(e.target.value)}
          aria-label={de ? 'Projektart' : 'Project type'}
          className="text-xs border border-gray-200 bg-white rounded-lg px-2.5 py-2"
        >
          <option value="">{de ? 'Alle Projektarten' : 'All project types'}</option>
          {Object.entries(PROJECT_TYPES).map(([id, name]) => (
            <option key={id} value={id}>{name[lang]}</option>
          ))}
        </select>
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={de ? 'Suchen...' : 'Search...'}
          aria-label={de ? 'Suchen' : 'Search'}
          className="text-xs border border-gray-200 bg-white rounded-lg px-2.5 py-2 w-44"
        />
        <button onClick={scan} className="ml-auto text-xs px-3 py-2 font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700">
          {de ? 'Scan jetzt starten' : 'Start scan now'}
        </button>
      </div>
      {scanMessage && <p className="text-xs text-gray-600" role="status">{scanMessage}</p>}

      <div className="grid lg:grid-cols-[340px_minmax(0,1fr)] gap-4 items-start">
        <div className="space-y-4">
          <RegionMap
            tenders={tenders}
            {...(hasDepartments
              ? {
                priorities: departmentRegions(profile.departments),
                labels: REACH_LABELS,
                hint: de ? 'Ergibt sich aus den Abteilungen.' : 'Follows from the departments.',
              }
              : {
                priorities: profile.region_priority,
                hint: de ? 'Klick auf ein Land wechselt die Stufe.' : 'Click a state to change its level.',
                onChange: region_priority => onProfileChange({ region_priority }),
              })}
          />
          <button onClick={onEditDepartments} className="text-xs text-blue-600 hover:underline">
            {hasDepartments
              ? (de ? 'Abteilungen bearbeiten' : 'Edit departments')
              : (de ? 'Eigene Regionen und Leistungen je Abteilung einstellen' : 'Set regions and services per department')}
          </button>
          {!hasDepartments && <label className="flex gap-2 items-start bg-white rounded-xl border border-gray-100 p-4 text-xs text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              checked={profile.show_change_orders}
              onChange={e => onProfileChange({ show_change_orders: e.target.checked })}
              className="mt-0.5"
            />
            {de
              ? 'Nachtrags- und Vertragsmanagement auch in pausierten Regionen zeigen (remote möglich)'
              : 'Show change-order and contract management in paused regions too (can be done remotely)'}
          </label>}
          <FitChart
            tenders={matches}
            profile={profile}
            visibleIds={visibleIds}
            selectedId={selectedId}
            onSelect={id => setSelectedId(id === selectedId ? null : id)}
          />
        </div>

        <div className="space-y-3">
          <p className="text-xs text-gray-600" role="status">
            {visible.length} {de ? `von ${tenders.length} Ausschreibungen` : `of ${tenders.length} tenders`}
            {topRated.length > 0 && (
              <span>
                {' · '}
                {de
                  ? `Trefferquote: ${hits} von ${topRated.length} bewerteten in den Top ${HIT_RATE_SIZE} passen`
                  : `Hit rate: ${hits} of ${topRated.length} rated in the top ${HIT_RATE_SIZE} fit`}
              </span>
            )}
          </p>
          {selected && (
            <TenderRow key={selected.id} tender={selected} profile={profile} selected onRate={rate} onWork={onWork} />
          )}
          {listed.slice(0, limit).map(t => (
            <TenderRow key={t.id} tender={t} profile={profile} selected={false} onRate={rate} onWork={onWork} />
          ))}
          {listed.length === 0 && !selected && (
            <p className="bg-white rounded-xl border border-gray-100 p-8 text-center text-sm text-gray-500">
              {tenders.length === 0
                ? (de ? 'Noch keine Ausschreibungen. Bitte einen Scan starten.' : 'No tenders yet. Please start a scan.')
                : (de ? 'Hier passt gerade nichts. Unter „Erweitert“ siehst du mehr.' : 'Nothing fits right now. “Extended” shows more.')}
            </p>
          )}
          {listed.length > limit && (
            <button
              onClick={() => setLimit(l => l + PAGE_SIZE)}
              className="w-full py-2.5 text-xs font-medium text-blue-600 bg-blue-50 rounded-xl border border-blue-100 hover:bg-blue-100"
            >
              {de ? `Weitere laden (${listed.length - limit})` : `Load more (${listed.length - limit})`}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
