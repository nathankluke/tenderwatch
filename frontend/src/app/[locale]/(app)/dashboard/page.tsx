'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import LeftPanel from '@/components/dashboard/LeftPanel'
import RightPanel from '@/components/dashboard/RightPanel'
import EmailRecipientsModal from '@/components/email/EmailRecipientsModal'
import SearchProfile from '@/components/learning/SearchProfile'
import Overview from '@/components/overview/Overview'
import type { RateHandler } from '@/components/overview/RatingButtons'
import { useProfiles } from '@/context/ProfileContext'
import { api, type DashboardData, type Profile, type RankedTender } from '@/lib/api'

const TABS = [
  { id: 'overview', de: 'Übersicht', en: 'Overview' },
  { id: 'projects', de: 'Meine Projekte', en: 'My projects' },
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
  const [projects, setProjects] = useState<DashboardData | null>(null)
  const [error, setError] = useState('')
  const [showEmailModal, setShowEmailModal] = useState(false)

  const loadProjects = useCallback(() => {
    if (activeProfileId) api.dashboard.get(activeProfileId).then(setProjects).catch(() => {})
  }, [activeProfileId])

  useEffect(() => {
    if (!activeProfileId) return
    let current = true
    setTenders(null)
    setError('')
    api.tenders.overview(activeProfileId)
      .then(data => { if (current) setTenders(data) })
      .catch(() => { if (current) setError(de ? 'Die Ausschreibungen konnten nicht geladen werden. Bitte die Seite neu laden.' : 'Could not load the tenders. Please reload the page.') })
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
    await api.tenders.setStatus(tender.id, { status: 'working_on', profile_id: activeProfileId })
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

  const lastScan = projects?.last_scrape_at
    && new Date(projects.last_scrape_at).toLocaleString(de ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' })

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
          onRate={rate}
          onWork={startWork}
        />
      ) : !error && (
        <p className="text-sm text-gray-500">{de ? 'Ausschreibungen werden geladen...' : 'Loading tenders...'}</p>
      ))}

      {tab === 'projects' && (
        <div className="max-w-2xl">
          <LeftPanel
            workingOn={projects?.working_on ?? []}
            interested={projects?.interested ?? []}
            completed={projects?.completed ?? []}
            profileId={profile.id}
            loading={!projects}
            onStatusChange={(id, status) => {
              patchTender(id, { status: (status ?? undefined) as RankedTender['status'] })
              loadProjects()
            }}
          />
        </div>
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
