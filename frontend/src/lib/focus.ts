/** What the current focus shows and how it is ordered. Mirrors backend/services/regions.py. */

import type { Priority, Profile, RankedTender, Rating } from './api'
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

type Focus = Pick<Profile, 'region_priority' | 'show_change_orders'>

/** The states a region stands for: itself, or all of DE/AT if only the country is known. */
export function statesOf(region: string): string[] {
  return region === 'DE' || region === 'AT'
    ? Object.keys(STATES).filter(s => s.startsWith(region))
    : [region]
}

export function priorityOf(tender: RankedTender, focus: Focus): Priority {
  const values = (tender.facts.regions ?? [])
    .flatMap(statesOf)
    .map(s => focus.region_priority[s] ?? 1)
  return (values.length ? Math.max(...values) : 1) as Priority
}

export const hasChangeOrders = (t: RankedTender) => !!t.analysis?.scopes.includes('nachtrag')

export function isVisible(t: RankedTender, focus: Focus, view: View): boolean {
  if (view === 'all') return true
  if (t.rating === 'spaeter' || t.rating === 'passt_nicht') return false
  if (t.score < VIEWS.find(v => v.id === view)!.minScore) return false
  return priorityOf(t, focus) > 0 || (focus.show_change_orders && hasChangeOrders(t))
}

export const sortValue = (t: RankedTender, focus: Focus) => t.rank + 10 * (priorityOf(t, focus) - 1)

export function regionName(region: string, de: boolean): string {
  if (region === 'DE') return de ? 'Deutschland' : 'Germany'
  if (region === 'AT') return de ? 'Österreich' : 'Austria'
  if (region === ABROAD) return de ? 'Andere Länder' : 'Other countries'
  return STATES[region].name
}
