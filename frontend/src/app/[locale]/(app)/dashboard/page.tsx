'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import RightPanel from '@/components/dashboard/RightPanel'
import Departments from '@/components/departments/Departments'
import EmailRecipientsModal from '@/components/email/EmailRecipientsModal'
import SearchProfile from '@/components/learning/SearchProfile'
import Overview from '@/components/overview/Overview'
import type { RateHandler } from '@/components/overview/RatingButtons'
import ProjectBoard, { needsMyVote } from '@/components/projects/ProjectBoard'
import { useProfiles } from '@/context/ProfileContext'
import { api, type Member, type Profile, type Project, type RankedTender } from '@/lib/api'

const TABS = [
  { id: 'overview', de: 'Übersicht', en: 'Overview' },
  { id: 'projects', de: 'Meine Projekte', en: 'My projects' },
  { id: 'departments', de: 'Abteilungen', en: 'Departments' },
  { id: 'profile', de: 'Suchprofil', en: 'Search profile' },
] as const

export default function DashboardPage() {
  const locale = useLocale()
  const de = locale === 'de'
  const t = useTranslations('dashboard')
  const { profiles, activeProfileId, toggleEmail, updateProfile, loading } = useProfiles()
  const profile = profiles.find(p => p.id === activeProfileId)

  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('overview')
  const [tenders, setTenders] = useState<RankedTender[] | null>(null)
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [lastScanAt, setLastScanAt] = useState<string>()
  const [error, setError] = useState('')
  const [showEmailModal, setShowEmailModal] = useState(false)

  const shownProfileId = useRef(activeProfileId)
  shownProfileId.current = activeProfileId

  const loadProjects = useCallback(async () => {
    if (!activeProfileId) return
    try {
      const list = await api.projects.list(activeProfileId)
      // The user may have switched to another profile in the meantime
      if (shownProfileId.current === activeProfileId) setProjects(list)
    } catch {
      setError(de ? 'Die Projekte konnten nicht geladen werden. Bitte die Seite neu laden.' : 'Could not load the projects. Please reload the page.')
    }
  }, [activeProfileId, de])

  useEffect(() => {
    api.dashboard.get().then(d => setLastScanAt(d.last_scrape_at)).catch(() => {})
  }, [])

  useEffect(() => {
    if (!activeProfileId) return
    let current = true
    setTenders(null)
    setProjects(null)
    setError('')
    api.tenders.overview(activeProfileId)
      .then(data => { if (current) setTenders(data) })
      .catch(() => { if (current) setError(de ? 'Die Ausschreibungen konnten nicht geladen werden. Bitte die Seite neu laden.' : 'Could not load the tenders. Please reload the page.') })
    api.team.get(activeProfileId).then(team => { if (current) setMembers(team.members) }).catch(() => {})
    loadProjects()
    return () => { current = false }
  }, [activeProfileId, loadProjects, de])

  const patchTender = (id: string, changes: Partial<RankedTender>) =>
    setTenders(prev => prev && prev.map(x => x.id === id ? { ...x, ...changes } : x))

  const rate: RateHandler = async (tender, rating, note) => {
    if (!profile) return
    const { status } = rating
      ? await api.tenders.rate(tender.id, { profile_id: profile.id, rating, note })
      : await api.tenders.removeRating(tender.id, profile.id)
    patchTender(tender.id, {
      rating,
      status: status ?? undefined,
      note: rating ? note ?? null : null,
      rated_at: rating ? new Date().toISOString() : null,
    })
    loadProjects()
  }

  const startWork = async (tender: RankedTender) => {
    if (!profile) return
    await api.tenders.setStatus(tender.id, { status: 'working_on', profile_id: profile.id })
    patchTender(tender.id, { status: 'working_on' })
    loadProjects()
  }

  const changeFocus = (changes: Partial<Profile>) => {
    if (!profile) return
    updateProfile(profile.id, changes).catch(() =>
      setError(de ? 'Die Einstellung wurde nicht gespeichert.' : 'The setting was not saved.'))
  }

  if (loading || !profile) {
    return <p className="p-6 text-sm text-gray-500">{de ? 'Laden...' : 'Loading...'}</p>
  }

  const openVotes = (projects ?? []).filter(p => needsMyVote(p, members)).length
  const lastScan = lastScanAt
    && new Date(lastScanAt).toLocaleString(de ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' })

  return (
    <div className="p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-bold text-gray-900">{profile.name}</h1>
        {lastScan && <span className="text-xs text-gray-500">{t('lastScan')}: {lastScan}</span>}
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => toggleEmail(profile.id)}
            aria-pressed={profile.daily_email_enabled}
            className={`text-xs px-3 py-1.5 rounded-lg border font-medium
              ${profile.daily_email_enabled
                ? 'bg-blue-50 text-blue-700 border-blue-200'
                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}
          >
            {de ? 'E-Mail-Report' : 'Email digest'}: {profile.daily_email_enabled ? (de ? 'an' : 'on') : (de ? 'aus' : 'off')}
          </button>
          <button
            onClick={() => setShowEmailModal(true)}
            className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 font-medium"
          >
            {de ? 'Verteiler' : 'Recipients'}
          </button>
        </div>
      </div>

      <nav className="flex gap-5 border-b border-gray-200">
        {TABS.map(x => (
          <button
            key={x.id}
            onClick={() => setTab(x.id)}
            aria-current={tab === x.id ? 'page' : undefined}
            className={`pb-2 -mb-px text-sm font-medium border-b-2
              ${tab === x.id ? 'border-blue-600 text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
          >
            {x[de ? 'de' : 'en']}
            {x.id === 'projects' && openVotes > 0 && (
              <span
                className="ml-1.5 text-xs bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full"
                title={de ? 'Deine Zustimmung fehlt' : 'Your approval is missing'}
              >
                {openVotes}
              </span>
            )}
          </button>
        ))}
      </nav>

      {error && <p className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2" role="alert">{error}</p>}

      {tab === 'overview' && (tenders ? (
        <Overview
          key={profile.id}
          profile={profile}
          tenders={tenders}
          onProfileChange={changeFocus}
          onEditDepartments={() => setTab('departments')}
          onRate={rate}
          onWork={startWork}
        />
      ) : !error && (
        <p className="text-sm text-gray-500">{de ? 'Ausschreibungen werden geladen...' : 'Loading tenders...'}</p>
      ))}

      {tab === 'projects' && (projects ? (
        <ProjectBoard
          profileId={profile.id}
          projects={projects}
          members={members}
          onChanged={async (id, status) => {
            if (status !== undefined) patchTender(id, { status: status ?? undefined })
            await loadProjects()
          }}
        />
      ) : !error && (
        <p className="text-sm text-gray-500">{de ? 'Projekte werden geladen...' : 'Loading projects...'}</p>
      ))}

      {tab === 'departments' && (
        <Departments
          key={profile.id}
          profile={profile}
          tenders={tenders ?? []}
          onSave={departments => updateProfile(profile.id, { departments })}
        />
      )}

      {tab === 'profile' && (
        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
          <SearchProfile
            key={profile.id}
            profile={profile}
            tenders={tenders ?? []}
            onSave={search_profile => updateProfile(profile.id, { search_profile })}
            onRate={rate}
          />
          <RightPanel profileId={profile.id} />
        </div>
      )}

      <EmailRecipientsModal
        profileId={profile.id}
        isOpen={showEmailModal}
        onClose={() => setShowEmailModal(false)}
      />
    </div>
  )
}
