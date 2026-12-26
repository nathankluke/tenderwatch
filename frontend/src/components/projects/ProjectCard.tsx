'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { shortTitle } from '@/components/overview/TenderRow'
import Deadline from '@/components/ui/Deadline'
import ScoreBadge from '@/components/ui/ScoreBadge'
import { api, type Member, type Project, type ProjectChanges } from '@/lib/api'
import { isVoteOpen, today } from './ProjectBoard'

const PRIORITIES = [
  { id: 1, de: '1 – sehr hoch', en: '1 – very high' },
  { id: 2, de: '2 – hoch', en: '2 – high' },
  { id: 3, de: '3 – mittel', en: '3 – medium' },
  { id: 4, de: '4 – niedrig', en: '4 – low' },
]
const NEXT: Record<Project['status'], { status: Project['status']; de: string; en: string }[]> = {
  interested: [{ status: 'working_on', de: 'Bearbeitung starten', en: 'Start working on it' }],
  working_on: [
    { status: 'bid', de: 'Angebot abgegeben', en: 'Bid submitted' },
    { status: 'no_bid', de: 'Kein Angebot', en: 'No bid' },
    { status: 'interested', de: 'Zurück zu Interessant', en: 'Back to interested' },
  ],
  bid: [{ status: 'working_on', de: 'Wieder öffnen', en: 'Reopen' }],
  no_bid: [{ status: 'working_on', de: 'Wieder öffnen', en: 'Reopen' }],
}

export default function ProjectCard({
  profileId,
  project,
  members,
  onChanged,
}: {
  profileId: string
  project: Project
  members: Member[]
  onChanged: (id: string, status?: Project['status'] | null) => Promise<void>
}) {
  const locale = useLocale()
  const de = locale === 'de'
  const lang = de ? 'de' : 'en'
  const me = members.find(m => m.me)
  const [notes, setNotes] = useState(project.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  const run = async (action: () => Promise<unknown>, status?: Project['status'] | null) => {
    setBusy(true)
    setError(false)
    try {
      await action()
      await onChanged(project.id, status)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const change = (changes: ProjectChanges) => run(() => api.projects.update(project.id, profileId, changes))

  const toggleAssignee = (id: string) => change({
    assignees: project.assignees.includes(id)
      ? project.assignees.filter(a => a !== id)
      : [...project.assignees, id],
  })

  const remove = () => {
    if (!confirm(de
      ? 'Projekt für das ganze Team entfernen? Zuordnung, Zustimmungen und Notizen gehen verloren.'
      : 'Remove the project for the whole team? Assignments, votes and notes are lost.')) return
    run(() => api.tenders.removeStatus(project.id, profileId), null)
  }

  return (
    <article className="bg-white rounded-xl border border-gray-100 p-4 space-y-4">
      <div className="flex gap-4">
        {project.score != null && <ScoreBadge score={project.score} />}
        <div className="min-w-0 flex-1 space-y-1.5">
          <Link href={`/${locale}/tenders/${project.id}`} className="font-semibold text-sm text-gray-900 hover:text-blue-600 break-words">
            {shortTitle(project.title)}
          </Link>
          {project.client && <p className="text-xs text-gray-500">{project.client}</p>}
          {project.summary && <p className="text-sm text-gray-600">{project.summary}</p>}
          <Deadline deadline={project.deadline} phase={project.facts?.phase} />
          {project.status === 'bid' && <p className="text-xs font-semibold text-green-700">{de ? 'Angebot abgegeben' : 'Bid submitted'}</p>}
          {project.status === 'no_bid' && <p className="text-xs font-semibold text-gray-600">{de ? 'Kein Angebot' : 'No bid'}</p>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs">
        <label className="flex items-center gap-2 text-gray-500">
          {de ? 'Priorität' : 'Priority'}
          <select
            value={project.priority ?? ''}
            disabled={busy}
            onChange={e => change({ priority: (Number(e.target.value) || null) as Project['priority'] })}
            className="border border-gray-200 bg-white text-gray-900 rounded-lg px-2 py-1.5"
          >
            <option value="">{de ? 'keine' : 'none'}</option>
            {PRIORITIES.map(p => <option key={p.id} value={p.id}>{p[lang]}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-gray-500 mr-0.5">{de ? 'Zuständig' : 'Assigned'}</span>
          {members.map(m => {
            const active = project.assignees.includes(m.user_id)
            return (
              <button
                key={m.user_id}
                aria-pressed={active}
                disabled={busy}
                onClick={() => toggleAssignee(m.user_id)}
                className={`px-2.5 py-1 rounded-lg border font-medium
                  ${active ? 'bg-blue-100 text-blue-800 border-blue-200' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
              >
                {m.name}
              </button>
            )
          })}
        </div>
      </div>

      {members.length > 1 && (project.status === 'interested' || project.votes.length > 0) && (
        <Approval
          project={project}
          members={members}
          me={me}
          busy={busy}
          onVote={(approve, comment) => run(() => api.projects.vote(project.id, profileId, approve, comment))}
          onDate={vote_until => change({ vote_until })}
        />
      )}

      <form onSubmit={e => { e.preventDefault(); change({ notes: notes.trim() || null }) }} className="flex items-end gap-2">
        <textarea
          value={notes}
          maxLength={4000}
          rows={2}
          onChange={e => setNotes(e.target.value)}
          aria-label={de ? 'Notizen' : 'Notes'}
          placeholder={de ? 'Notizen für das Team' : 'Notes for the team'}
          className="flex-1 min-w-0 text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {notes.trim() !== (project.notes ?? '') && (
          <button disabled={busy} className="text-xs px-3 py-2 rounded-lg bg-blue-600 text-white font-medium disabled:opacity-50">
            {de ? 'Speichern' : 'Save'}
          </button>
        )}
      </form>

      <div className="flex flex-wrap items-center gap-2">
        {NEXT[project.status].map(n => (
          <button
            key={n.status}
            disabled={busy}
            onClick={() => run(() => api.tenders.setStatus(project.id, { status: n.status, profile_id: profileId }), n.status)}
            className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {n[lang]}
          </button>
        ))}
        {project.url && (
          <a href={project.url} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline ml-2">
            {de ? 'Bekanntmachung auf TED' : 'Notice on TED'}
          </a>
        )}
        <button disabled={busy} onClick={remove} className="ml-auto text-xs text-gray-500 hover:text-red-600">
          {de ? 'Entfernen' : 'Remove'}
        </button>
      </div>
      {error && (
        <p className="text-xs text-red-600" role="alert">
          {de ? 'Nicht gespeichert. Bitte noch einmal versuchen.' : 'Not saved. Please try again.'}
        </p>
      )}
    </article>
  )
}

function Approval({
  project,
  members,
  me,
  busy,
  onVote,
  onDate,
}: {
  project: Project
  members: Member[]
  me?: Member
  busy: boolean
  onVote: (approve: boolean, comment?: string) => void
  onDate: (date: string | null) => void
}) {
  const de = useLocale() === 'de'
  const open = isVoteOpen(project)
  const voteOf = (m: Member) => project.votes.find(v => v.user_id === m.user_id)
  const mine = me && voteOf(me)
  const [comment, setComment] = useState(mine?.comment ?? '')

  const votes = members.map(voteOf)
  const missing = votes.filter(v => !v).length
  const against = votes.filter(v => v && !v.approve).length
  const result = against
    ? (de ? `${against} dagegen` : `${against} against`)
    : missing
      ? (de ? `${missing} ${missing === 1 ? 'Antwort fehlt' : 'Antworten fehlen'}` : `${missing} missing`)
      : (de ? 'Alle haben zugestimmt' : 'Everyone agreed')

  return (
    <div className="bg-gray-50 rounded-lg p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <h3 className="font-semibold text-gray-900">{de ? 'Zustimmung' : 'Approval'}: {result}</h3>
        {project.status === 'interested' && (
          <label className="flex items-center gap-1.5 text-gray-500 ml-auto">
            {open ? (de ? 'Antwort bis' : 'Answer by') : (de ? 'Frist abgelaufen, verlängern bis' : 'Expired, extend to')}
            <input
              type="date"
              value={project.vote_until ?? ''}
              min={today()}
              disabled={busy}
              onChange={e => onDate(e.target.value || null)}
              className="border border-gray-200 bg-white text-gray-900 rounded-lg px-2 py-1"
            />
          </label>
        )}
      </div>
      <ul className="space-y-1">
        {members.map(m => {
          const vote = voteOf(m)
          return (
            <li key={m.user_id} className="flex gap-2">
              <span className="w-32 flex-shrink-0 text-gray-700 break-words">{m.name}</span>
              <span className={vote ? (vote.approve ? 'text-green-700 font-medium' : 'text-red-700 font-medium') : 'text-gray-500'}>
                {vote
                  ? (vote.approve ? (de ? 'Dafür' : 'Yes') : (de ? 'Dagegen' : 'No'))
                  : open ? (de ? 'offen' : 'open') : (de ? 'keine Antwort' : 'no answer')}
              </span>
              {vote?.comment && <span className="text-gray-600 min-w-0 break-words">{vote.comment}</span>}
            </li>
          )
        })}
      </ul>
      {open && me && (
        <div className="flex flex-wrap gap-1.5">
          <input
            value={comment}
            maxLength={1000}
            onChange={e => setComment(e.target.value)}
            aria-label={de ? 'Begründung' : 'Reason'}
            placeholder={de ? 'Begründung (freiwillig)' : 'Reason (optional)'}
            className="flex-1 min-w-40 border border-gray-200 bg-white rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {[true, false].map(approve => (
            <button
              key={String(approve)}
              disabled={busy}
              aria-pressed={mine?.approve === approve}
              onClick={() => onVote(approve, comment.trim() || undefined)}
              className={`px-3 py-1.5 rounded-lg border font-medium disabled:opacity-50
                ${mine?.approve === approve
                  ? (approve ? 'bg-green-100 text-green-800 border-green-200' : 'bg-red-50 text-red-700 border-red-200')
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              {approve ? (de ? 'Dafür' : 'Yes') : (de ? 'Dagegen' : 'No')}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
