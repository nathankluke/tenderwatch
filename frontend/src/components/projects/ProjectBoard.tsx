'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import type { Member, Project } from '@/lib/api'
import ProjectCard from './ProjectCard'

const SECTIONS: { id: string; de: string; en: string; statuses: Project['status'][] }[] = [
  { id: 'interested', de: 'Interessant', en: 'Interested', statuses: ['interested'] },
  { id: 'working_on', de: 'In Bearbeitung', en: 'Working on', statuses: ['working_on'] },
  { id: 'done', de: 'Abgeschlossen', en: 'Completed', statuses: ['bid', 'no_bid'] },
]

export const today = () => new Date().toLocaleDateString('sv-SE') // YYYY-MM-DD in local time

export const isVoteOpen = (p: Project) =>
  p.status === 'interested' && (!p.vote_until || p.vote_until >= today())

export const needsMyVote = (p: Project, members: Member[]) => {
  const me = members.find(m => m.me)
  return members.length > 1 && !!me && isVoteOpen(p) && !p.votes.some(v => v.user_id === me.user_id)
}

export default function ProjectBoard({
  profileId,
  projects,
  members,
  onChanged,
}: {
  profileId: string
  projects: Project[]
  members: Member[]
  /** The status is only given if it changed; null means the project was removed */
  onChanged: (id: string, status?: Project['status'] | null) => Promise<void>
}) {
  const locale = useLocale()
  const de = locale === 'de'
  const [onlyMine, setOnlyMine] = useState(false)
  const me = members.find(m => m.me)

  const shown = projects
    .filter(p => !onlyMine || (me && p.assignees.includes(me.user_id)))
    .sort((a, b) => (a.priority ?? 5) - (b.priority ?? 5)
      || (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999'))

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-gray-600">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)} />
          {de ? 'Nur mir zugeordnete Projekte' : 'Only projects assigned to me'}
        </label>
        {members.length === 1 && (
          <Link href={`/${locale}/settings`} className="text-blue-600 hover:underline">
            {de ? 'Kollegen einladen, um gemeinsam zu entscheiden' : 'Invite colleagues to decide together'}
          </Link>
        )}
      </div>

      {SECTIONS.map(section => {
        const list = shown.filter(p => section.statuses.includes(p.status))
        return (
          <section key={section.id} className="space-y-3">
            <h2 className="text-sm font-semibold text-gray-900">
              {section[de ? 'de' : 'en']} <span className="font-normal text-gray-500">({list.length})</span>
            </h2>
            {list.map(p => (
              <ProjectCard key={p.id} profileId={profileId} project={p} members={members} onChanged={onChanged} />
            ))}
            {list.length === 0 && (
              <p className="text-xs text-gray-500">{de ? 'Keine Projekte' : 'No projects'}</p>
            )}
          </section>
        )
      })}
    </div>
  )
}
