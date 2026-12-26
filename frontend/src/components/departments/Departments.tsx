'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import RegionMap from '@/components/overview/RegionMap'
import type { Department, Priority, Profile, RankedTender, Reach } from '@/lib/api'
import { ABROAD, departmentFit, PROJECT_TYPES, REACHES, SCOPES } from '@/lib/focus'
import { STATES } from '@/lib/states'

const AREAS = [
  { de: 'Norddeutschland', en: 'Northern Germany', states: ['DEF', 'DE6', 'DE5', 'DE9', 'DE8'] },
  { de: 'Ostdeutschland', en: 'Eastern Germany', states: ['DE3', 'DE4', 'DED', 'DEE', 'DEG'] },
  { de: 'Westdeutschland', en: 'Western Germany', states: ['DEA', 'DE7', 'DEB', 'DEC'] },
  { de: 'Süddeutschland', en: 'Southern Germany', states: ['DE1', 'DE2'] },
]
const HOME_LABELS = [
  { de: 'Nicht unsere Region', en: 'Not our region' },
  { de: '', en: '' },
  { de: 'Unsere Region', en: 'Our region' },
]

const chip = (active: boolean) => `text-xs px-2.5 py-1 rounded-lg border font-medium transition-colors
  ${active ? 'bg-blue-100 text-blue-800 border-blue-200' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`

const toggled = <T,>(list: T[], item: T) =>
  list.includes(item) ? list.filter(x => x !== item) : [...list, item]

export default function Departments({
  profile,
  tenders,
  onSave,
}: {
  profile: Profile
  tenders: RankedTender[]
  onSave: (departments: Department[]) => Promise<void>
}) {
  const de = useLocale() === 'de'
  const lang = de ? 'de' : 'en'
  const [departments, setDepartments] = useState(profile.departments)
  const [openId, setOpenId] = useState<string | undefined>(profile.departments[0]?.id)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const changed = JSON.stringify(departments) !== JSON.stringify(profile.departments)
  const incomplete = departments.some(d => !d.name.trim() || !Object.keys(d.scopes).length)

  const update = (id: string, changes: Partial<Department>) => {
    setMessage('')
    setDepartments(prev => prev.map(d => d.id === id ? { ...d, ...changes } : d))
  }

  const add = () => {
    const id = crypto.randomUUID()
    setMessage('')
    setDepartments(prev => [...prev, { id, name: '', regions: [], scopes: {}, project_types: [] }])
    setOpenId(id)
  }

  const remove = (d: Department) => {
    if (d.name && !confirm(de ? `Abteilung „${d.name}“ löschen?` : `Delete department “${d.name}”?`)) return
    setMessage('')
    setDepartments(prev => prev.filter(x => x.id !== d.id))
  }

  const setReach = (d: Department, scope: string, reach: Reach | '') => {
    const { [scope]: _, ...others } = d.scopes
    update(d.id, { scopes: reach ? { ...others, [scope]: reach } : others })
  }

  const save = async () => {
    setSaving(true)
    setMessage('')
    try {
      await onSave(departments.map(d => ({ ...d, name: d.name.trim() })))
      setDepartments(prev => prev.map(d => ({ ...d, name: d.name.trim() })))
      setMessage(de ? 'Gespeichert. Die Übersicht ist schon neu sortiert.' : 'Saved. The overview is already re-sorted.')
    } catch {
      setMessage(de ? 'Nicht gespeichert. Bitte noch einmal versuchen.' : 'Not saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-4xl space-y-4">
      <p className="text-sm text-gray-600">
        {de
          ? 'Lege für jede Abteilung oder Kostenstelle fest, was sie anbietet und wo. In der Übersicht stehen weiterhin alle Projekte in einer Liste, mit der passenden Abteilung.'
          : 'Set what each department or cost centre offers, and where. The overview still shows one list, with the matching department.'}
      </p>

      {departments.map(d => {
        const fits = tenders.map(t => departmentFit(t, d))
        const open = openId === d.id
        return (
          <section key={d.id} className="bg-white rounded-xl border border-gray-100">
            <div className="flex flex-wrap items-center gap-3 p-4">
              <button
                onClick={() => setOpenId(open ? undefined : d.id)}
                aria-expanded={open}
                className="text-sm font-semibold text-gray-900 hover:text-blue-600"
              >
                {open ? '▾' : '▸'} {d.name || (de ? 'Neue Abteilung' : 'New department')}
              </button>
              <span className="text-xs text-gray-500">
                {de
                  ? `${fits.filter(f => f === 2).length} offene Ausschreibungen passen, ${fits.filter(f => f === 1).length} zum Teil`
                  : `${fits.filter(f => f === 2).length} open tenders fit, ${fits.filter(f => f === 1).length} in part`}
              </span>
              <button onClick={() => remove(d)} className="ml-auto text-xs text-gray-500 hover:text-red-600">
                {de ? 'Löschen' : 'Delete'}
              </button>
            </div>

            {open && (
              <div className="grid md:grid-cols-[minmax(0,1fr)_300px] gap-6 p-4 pt-0 items-start">
                <div className="space-y-5">
                  <label className="block text-xs font-semibold text-gray-900">
                    {de ? 'Name' : 'Name'}
                    <input
                      value={d.name}
                      maxLength={80}
                      onChange={e => update(d.id, { name: e.target.value })}
                      placeholder={de ? 'z. B. Bauüberwachung Nord' : 'e.g. Site supervision north'}
                      className="mt-1 w-full text-sm font-normal border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </label>

                  <div>
                    <h3 className="text-xs font-semibold text-gray-900 mb-1.5">
                      {de ? 'Welche Leistung wird wo angeboten?' : 'Which service is offered where?'}
                    </h3>
                    <div className="space-y-1.5">
                      {Object.entries(SCOPES).filter(([id]) => id !== 'sonstiges').map(([id, name]) => (
                        <label key={id} className="flex items-center justify-between gap-3 text-sm text-gray-700">
                          {name[lang]}
                          <select
                            value={d.scopes[id] ?? ''}
                            onChange={e => setReach(d, id, e.target.value as Reach | '')}
                            className={`text-xs border border-gray-200 bg-white rounded-lg px-2 py-1.5 w-52
                              ${d.scopes[id] ? 'text-gray-900' : 'text-gray-400'}`}
                          >
                            <option value="">{de ? 'Nicht anbieten' : 'Not offered'}</option>
                            {REACHES.map(r => <option key={r.id} value={r.id}>{r[lang]}</option>)}
                          </select>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-gray-900 mb-1.5">
                      {de ? 'Projektarten (nichts gewählt = alle)' : 'Project types (none selected = all)'}
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(PROJECT_TYPES).map(([id, name]) => (
                        <button
                          key={id}
                          aria-pressed={d.project_types.includes(id)}
                          onClick={() => update(d.id, { project_types: toggled(d.project_types, id) })}
                          className={chip(d.project_types.includes(id))}
                        >
                          {name[lang]}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {AREAS.map(a => {
                      const all = a.states.every(s => d.regions.includes(s))
                      return (
                        <button
                          key={a.de}
                          aria-pressed={all}
                          onClick={() => update(d.id, {
                            regions: [...d.regions.filter(r => !a.states.includes(r)), ...(all ? [] : a.states)],
                          })}
                          className={chip(all)}
                        >
                          {a[lang]}
                        </button>
                      )
                    })}
                  </div>
                  <RegionMap
                    tenders={tenders}
                    priorities={Object.fromEntries(
                      [...Object.keys(STATES), ABROAD].map(s => [s, d.regions.includes(s) ? 2 : 0] as [string, Priority])
                    )}
                    labels={HOME_LABELS}
                    levels={[0, 2]}
                    hint={de ? 'Klicke auf die Länder, in denen ihr arbeitet.' : 'Click the states you work in.'}
                    onChange={p => update(d.id, { regions: Object.keys(p).filter(s => p[s] === 2) })}
                  />
                </div>
              </div>
            )}
          </section>
        )
      })}

      <div className="flex flex-wrap items-center gap-3">
        <button onClick={add} className="text-sm px-4 py-2 rounded-lg border border-gray-200 bg-white font-medium text-gray-700 hover:bg-gray-50">
          {de ? 'Abteilung hinzufügen' : 'Add department'}
        </button>
        <button
          onClick={save}
          disabled={!changed || incomplete || saving}
          className="text-sm px-4 py-2 rounded-lg bg-blue-600 text-white font-medium disabled:opacity-40"
        >
          {de ? 'Speichern' : 'Save'}
        </button>
        <p className="text-xs text-gray-600" role="status">
          {message || (changed && incomplete && (de ? 'Jede Abteilung braucht einen Namen und mindestens eine Leistung.' : 'Every department needs a name and at least one service.'))}
        </p>
      </div>
    </div>
  )
}
