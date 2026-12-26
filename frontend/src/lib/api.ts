/**
 * Typed fetch wrapper for the FastAPI backend.
 * Automatically attaches the Supabase auth token.
 */

import { createClient } from './supabase/client'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'

async function getToken(): Promise<string | null> {
  const supabase = createClient()
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

export class ApiError extends Error {
  constructor(public status: number, body: string) {
    super(`API ${status}: ${body}`)
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await getToken()
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  }
  const res = await fetch(`${API_URL}${path}`, { ...options, headers })
  if (!res.ok) {
    const err = await res.text()
    throw new ApiError(res.status, err)
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

// ── Profiles ──────────────────────────────────────────────────────────────
export const api = {
  profiles: {
    list: ()                           => request<Profile[]>('/profiles'),
    create: (body: { name: string; description?: string }) =>
      request<Profile>('/profiles', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: string, body: Partial<Profile>) =>
      request<Profile>(`/profiles/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete: (id: string)               => request<void>(`/profiles/${id}`, { method: 'DELETE' }),
    learn: (id: string)                => request<{ proposal: string }>(`/profiles/${id}/learn`, { method: 'POST' }),
    testEmail: (id: string)            => request<{ email: string }>(`/profiles/${id}/test-email`, { method: 'POST' }),
    toggleEmail: (id: string)          => request<{ daily_email_enabled: boolean }>(`/profiles/${id}/email-toggle`, { method: 'PUT' }),
  },

  keywords: {
    list: (profileId: string)          => request<Keyword[]>(`/profiles/${profileId}/keywords`),
    add: (profileId: string, body: { keyword: string; category: string }) =>
      request<Keyword>(`/profiles/${profileId}/keywords`, { method: 'POST', body: JSON.stringify(body) }),
    delete: (profileId: string, keywordId: string) =>
      request<void>(`/profiles/${profileId}/keywords/${keywordId}`, { method: 'DELETE' }),
    approve: (profileId: string, keywords: { keyword: string; category: string }[]) =>
      request<{ inserted: number }>(`/profiles/${profileId}/keywords/approve`, {
        method: 'POST', body: JSON.stringify({ keywords }),
      }),
  },

  tenders: {
    list: (params: TenderListParams)   => {
      const p = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== 'undefined'))
      return request<Tender[]>(`/tenders?${new URLSearchParams(p as any)}`)
    },
    overview: (profileId: string)      => request<RankedTender[]>(`/tenders/overview?profile_id=${profileId}`),
    get: (id: string, profileId: string) => request<TenderDetail>(`/tenders/${id}?profile_id=${profileId}`),
    rate: (id: string, body: { profile_id: string; rating: Rating; note?: string }) =>
      request<{ status: Tender['status'] | null }>(`/tenders/${id}/rating`, { method: 'PUT', body: JSON.stringify(body) }),
    removeRating: (id: string, profileId: string) =>
      request<{ status: Tender['status'] | null }>(`/tenders/${id}/rating?profile_id=${profileId}`, { method: 'DELETE' }),
    setStatus: (id: string, body: { status: string; profile_id: string }) =>
      request<{ status: string }>(`/tenders/${id}/status`, { method: 'POST', body: JSON.stringify(body) }),
    removeStatus: (id: string, profileId: string) =>
      request<void>(`/tenders/${id}/status?profile_id=${profileId}`, { method: 'DELETE' }),
    extractKeywords: (id: string, profileId: string) =>
      request<{ extracted_keywords: ExtractedKeyword[] }>(`/tenders/${id}/extract-keywords?profile_id=${profileId}`, { method: 'POST' }),
  },

  dashboard: {
    get: ()                            => request<DashboardData>('/dashboard'),
    scan: (profileId?: string)          => request<{ status: string }>(`/dashboard/scan${profileId ? `?profile_id=${profileId}` : ''}`, { method: 'POST' }),
  },

  projects: {
    list: (profileId: string)          => request<Project[]>(`/projects?profile_id=${profileId}`),
    update: (id: string, profileId: string, changes: ProjectChanges) =>
      request<void>(`/projects/${id}`, { method: 'PUT', body: JSON.stringify({ profile_id: profileId, ...changes }) }),
    vote: (id: string, profileId: string, approve: boolean, comment?: string) =>
      request<void>(`/projects/${id}/vote`, { method: 'PUT', body: JSON.stringify({ profile_id: profileId, approve, comment }) }),
  },

  team: {
    get: (profileId: string)           => request<Team>(`/profiles/${profileId}/members`),
    renameMe: (profileId: string, name: string) =>
      request<{ name: string }>(`/profiles/${profileId}/members/me`, { method: 'PUT', body: JSON.stringify({ name }) }),
    remove: (profileId: string, userId: string) =>
      request<void>(`/profiles/${profileId}/members/${userId}`, { method: 'DELETE' }),
    invite: (profileId: string, body: { name: string; email: string }) =>
      request<{ token: string }>(`/profiles/${profileId}/invites`, { method: 'POST', body: JSON.stringify(body) }),
    withdrawInvite: (profileId: string, inviteId: string) =>
      request<void>(`/profiles/${profileId}/invites/${inviteId}`, { method: 'DELETE' }),
  },

  invites: {
    info: (token: string) =>
      request<{ email: string; name: string; profile_name: string }>('/invites/info', { method: 'POST', body: JSON.stringify({ token }) }),
    accept: (body: { token: string; name: string; password: string }) =>
      request<{ email: string }>('/invites/accept', { method: 'POST', body: JSON.stringify(body) }),
    join: (token: string) =>
      request<{ email: string }>('/invites/join', { method: 'POST', body: JSON.stringify({ token }) }),
  },

  uploads: {
    list: (profileId: string)          => request<PdfUpload[]>(`/profiles/${profileId}/uploads`),
    approve: (profileId: string, uploadId: string, keywords: ExtractedKeyword[]) =>
      request<{ saved: number }>(`/profiles/${profileId}/upload-pdf/${uploadId}/approve`, {
        method: 'POST', body: JSON.stringify({ keywords }),
      }),
    delete: (profileId: string, uploadId: string) =>
      request<void>(`/profiles/${profileId}/uploads/${uploadId}`, { method: 'DELETE' }),
  },

  emailRecipients: {
    list: (profileId: string) =>
      request<EmailRecipient[]>(`/profiles/${profileId}/email-recipients`),
    add: (profileId: string, body: { email: string; name?: string }) =>
      request<EmailRecipient>(`/profiles/${profileId}/email-recipients`, {
        method: 'POST', body: JSON.stringify(body),
      }),
    delete: (profileId: string, recipientId: string) =>
      request<void>(`/profiles/${profileId}/email-recipients/${recipientId}`, {
        method: 'DELETE',
      }),
  },
}

// ── Types ──────────────────────────────────────────────────────────────────
export interface Profile {
  id: string
  user_id: string
  name: string
  description?: string
  daily_email_enabled: boolean
  search_profile: string
  learned_at: string | null
  region_priority: Record<string, Priority>
  show_change_orders: boolean
  departments: Department[]
  role: 'owner' | 'member'
  created_at: string
}

/** How far a service is offered: home regions, all of Germany or everywhere */
export type Reach = 'home' | 'de' | 'all'

export interface Department {
  id: string
  name: string
  regions: string[]
  scopes: Record<string, Reach>
  /** Empty means all project types */
  project_types: string[]
}

/** 0 = paused, 1 = normal, 2 = preferred */
export type Priority = 0 | 1 | 2
export type Rating = 'passt' | 'spaeter' | 'passt_nicht'

export interface Keyword {
  id: string
  profile_id: string
  keyword: string
  category: 'leistung' | 'allgemein' | 'firma'
  source: string
  approved: boolean
  created_at: string
}

export interface Tender {
  id: string
  external_id: string
  platform: string
  title: string
  client?: string
  deadline?: string
  publication_date?: string
  summary?: string
  url?: string
  pdf_url?: string
  score?: number
  matched_keywords?: string[]
  facts?: TenderFacts
  status?: 'interested' | 'working_on' | 'dismissed' | 'bid' | 'no_bid'
  created_at: string
}

export interface TenderFacts {
  regions?: string[]
  city?: string
  start?: string
  months?: number
  value?: number
  lots?: number
  /** Missing if TED does not make it clear */
  phase?: 'angebot' | 'teilnahme' | 'interesse' | 'vorinformation'
}

export interface TenderAnalysis {
  project_type: string
  scopes: string[]
  main_scope?: string
  presence?: 'vor_ort' | 'remote' | 'nicht_genannt'
  effort: string
  value: string
  duration: string
}

export interface RankedTender extends Tender {
  score: number
  rank: number
  reason: string | null
  facts: TenderFacts
  analysis: TenderAnalysis | null
  rating: Rating | null
  note: string | null
  rated_at: string | null
}

export interface TenderDetail extends Tender {
  analysis?: TenderAnalysis | null
  reason?: string | null
  description?: string
  notes?: string
}

export interface TenderListParams {
  profile_id?: string
  min_score?: number
  platform?: string
  search?: string
  limit?: number
  offset?: number
}

export interface ExtractedKeyword {
  keyword: string
  category: string
}

export interface DashboardData {
  last_scrape_at?: string
  last_scrape_status?: string
}

export interface Project extends Tender {
  status: 'interested' | 'working_on' | 'bid' | 'no_bid'
  analysis: TenderAnalysis | null
  notes: string | null
  /** 1 = highest */
  priority: 1 | 2 | 3 | 4 | null
  vote_until: string | null
  assignees: string[]
  votes: { user_id: string; approve: boolean; comment: string | null }[]
}

export type ProjectChanges = Partial<Pick<Project, 'priority' | 'vote_until' | 'notes' | 'assignees'>>

export interface Member {
  user_id: string
  name: string
  email: string
  role: 'owner' | 'member'
  me: boolean
}

export interface Team {
  role: 'owner' | 'member'
  members: Member[]
  invites: { id: string; name: string; email: string; expires_at: string }[]
}

export interface PdfUpload {
  id: string
  filename: string
  project_name?: string
  storage_path?: string
  status: string
  created_at: string
  extracted_keywords?: ExtractedKeyword[]
}

export interface EmailRecipient {
  id: string
  profile_id: string
  email: string
  name?: string
  created_at: string
}
