/** What the current focus shows and how it is ordered. Mirrors backend/services/regions.py. */

import type { Department, Priority, Profile, RankedTender, Rating, Reach } from './api'
import { STATES } from './states'

export const ABROAD = 'XX'
export const PRIORITY_LABELS: { de: string; en: string }[] = [
  { de: 'Pausiert', en: 'Paused' },
  { de: 'Normal', en: 'Normal' },
  { de: 'Vorrang', en: 'Preferred' },
]

export type View = 'exact' | 'wide' | 'all'
export const VIEWS: { id: View; de: string; en: string; minScore: number }[] = [
  { id: 'exact', de: 'Passt genau', en: 'Best fit', minScore: 7 },
  { id: 'wide', de: 'Erweitert', en: 'Extended', minScore: 5 },
  { id: 'all', de: 'Alle', en: 'All', minScore: 0 },
]

export const RATINGS: { id: Rating; de: string; en: string }[] = [
  { id: 'passt', de: 'Passt', en: 'Fits' },
  { id: 'spaeter', de: 'Später', en: 'Later' },
  { id: 'passt_nicht', de: 'Passt nicht', en: 'Does not fit' },
]

export const PROJECT_TYPES: Record<string, { de: string; en: string }> = {
  strasse: { de: 'Straße', en: 'Road' },
  bruecke: { de: 'Brücke', en: 'Bridge' },
  bahn: { de: 'Bahn', en: 'Rail' },
  tunnel: { de: 'Tunnel', en: 'Tunnel' },
  strom: { de: 'Stromnetz', en: 'Power grid' },
  gas_waerme: { de: 'Gas und Wärme', en: 'Gas and heat' },
  wasser: { de: 'Wasser', en: 'Water' },
  flughafen: { de: 'Flughafen', en: 'Airport' },
  hochbau: { de: 'Hochbau', en: 'Buildings' },
  umwelt: { de: 'Umwelt', en: 'Environment' },
  sonstiges: { de: 'Sonstiges', en: 'Other' },
}

export const SCOPES: Record<string, { de: string; en: string }> = {
  nachtrag: { de: 'Nachtrags-/Vertragsmanagement', en: 'Change orders / contracts' },
  bauueberwachung: { de: 'Bauüberwachung', en: 'Site supervision' },
  projektsteuerung: { de: 'Projektsteuerung', en: 'Project management' },
  planung: { de: 'Planung', en: 'Design' },
  fachueberwachung: { de: 'Fachüberwachung', en: 'Specialist supervision' },
  bau_lieferung: { de: 'Bau/Lieferung', en: 'Works/supplies' },
  betrieb_it: { de: 'Betrieb/IT', en: 'Operations/IT' },
  sonstiges: { de: 'Sonstiges', en: 'Other' },
}

type Focus = Pick<Profile, 'region_priority' | 'show_change_orders' | 'departments'>

/** Column names of the fit chart and legend of the map once there are departments. */
export const FIT_LABELS = [
  { de: 'Passt nicht', en: 'No fit' },
  { de: 'Teilleistung', en: 'Partial' },
  { de: 'Passt', en: 'Fits' },
]
export const REACH_LABELS = [
  { de: 'Nicht im Suchgebiet', en: 'Not covered' },
  { de: 'Nur einzelne Leistungen', en: 'Some services only' },
  { de: 'Unsere Region', en: 'Our region' },
]
export const REACHES: { id: Reach; de: string; en: string }[] = [
  { id: 'home', de: 'Nur in unseren Regionen', en: 'Our regions only' },
  { id: 'de', de: 'Deutschlandweit', en: 'All of Germany' },
  { id: 'all', de: 'Überall, auch im Ausland', en: 'Everywhere, abroad too' },
]

/** The states a region stands for: itself, or all of DE/AT if only the country is known. */
export function statesOf(region: string): string[] {
  return region === 'DE' || region === 'AT'
    ? Object.keys(STATES).filter(s => s.startsWith(region))
    : [region]
}

const covers = (reach: Reach, regions: string[]) =>
  reach === 'all' || (reach === 'de' && (!regions.length || regions.some(r => r.startsWith('DE'))))

/** 2 = the main service fits, 1 = only a part of the contract fits, 0 = nothing does. */
export function departmentFit(t: RankedTender, d: Department): Priority {
  const regions = t.facts.regions ?? []
  if (d.project_types.length && !d.project_types.includes(t.analysis?.project_type ?? '')) return 0
  const states = regions.flatMap(statesOf)
  const atHome = !states.length || states.some(s => d.regions.includes(s))
  if (!t.analysis) return atHome ? 1 : 0

  const fitting = t.analysis.scopes.filter(s => d.scopes[s] && (atHome || covers(d.scopes[s], regions)))
  if (!fitting.length) return 0
  if (!atHome && t.analysis.presence === 'vor_ort') return 1
  return fitting.includes(t.analysis.main_scope ?? fitting[0]) ? 2 : 1
}

/** What each state means to the departments, for the map. */
export function departmentRegions(departments: Department[]): Record<string, Priority> {
  const level = (state: string): Priority => {
    if (departments.some(d => d.regions.includes(state))) return 2
    return departments.some(d => Object.values(d.scopes).some(r => covers(r, [state]))) ? 1 : 0
  }
  return Object.fromEntries([...Object.keys(STATES), ABROAD].map(s => [s, level(s)]))
}

/** 0-2, from the departments if there are any, otherwise from the priority of the region. */
export function fitLevel(t: RankedTender, focus: Focus): Priority {
  if (focus.departments.length) {
    return Math.max(...focus.departments.map(d => departmentFit(t, d))) as Priority
  }
  const values = (t.facts.regions ?? [])
    .flatMap(statesOf)
    .map(s => focus.region_priority[s] ?? 1)
  return (values.length ? Math.max(...values) : 1) as Priority
}

export const hasChangeOrders = (t: RankedTender) => !!t.analysis?.scopes.includes('nachtrag')

export function isVisible(t: RankedTender, focus: Focus, view: View): boolean {
  if (view === 'all') return true
  if (t.rating === 'spaeter' || t.rating === 'passt_nicht') return false
  if (t.score < VIEWS.find(v => v.id === view)!.minScore) return false
  const level = fitLevel(t, focus)
  if (focus.departments.length) return level >= (view === 'exact' ? 2 : 1)
  return level > 0 || (focus.show_change_orders && hasChangeOrders(t))
}

export const sortValue = (t: RankedTender, focus: Focus) => t.rank + 10 * (fitLevel(t, focus) - 1)

export function regionName(region: string, de: boolean): string {
  if (region === 'DE') return de ? 'Deutschland' : 'Germany'
  if (region === 'AT') return de ? 'Österreich' : 'Austria'
  if (region === ABROAD) return de ? 'Andere Länder' : 'Other countries'
  return STATES[region].name
}
