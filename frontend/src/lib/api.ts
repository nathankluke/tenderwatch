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
    throw new Error(`API ${res.status}: ${err}`)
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
    get: (id: string)                  => request<TenderDetail>(`/tenders/${id}`),
    rate: (id: string, body: { profile_id: string; rating: Rating; note?: string }) =>
      request<{ status: Tender['status'] | null }>(`/tenders/${id}/rating`, { method: 'PUT', body: JSON.stringify(body) }),
    removeRating: (id: string, profileId: string) =>
      request<{ status: Tender['status'] | null }>(`/tenders/${id}/rating?profile_id=${profileId}`, { method: 'DELETE' }),
    setStatus: (id: string, body: { status: string; profile_id?: string; notes?: string }) =>
      request<{ status: string }>(`/tenders/${id}/status`, { method: 'POST', body: JSON.stringify(body) }),
    removeStatus: (id: string)         => request<void>(`/tenders/${id}/status`, { method: 'DELETE' }),
    extractKeywords: (id: string, profileId: string) =>
      request<{ extracted_keywords: ExtractedKeyword[] }>(`/tenders/${id}/extract-keywords?profile_id=${profileId}`, { method: 'POST' }),
  },

  dashboard: {
    get: (profileId?: string)          => request<DashboardData>(`/dashboard${profileId ? `?profile_id=${profileId}` : ''}`),
    scan: (profileId?: string)          => request<{ status: string }>(`/dashboard/scan${profileId ? `?profile_id=${profileId}` : ''}`, { method: 'POST' }),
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
  created_at: string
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
}

export interface TenderAnalysis {
  project_type: string
  scopes: string[]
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
  facts?: TenderFacts
  analysis?: TenderAnalysis | null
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
  working_on: Tender[]
  interested: Tender[]
  completed: Tender[]
  recent_tenders: Tender[]
  last_scrape_at?: string
  last_scrape_status?: string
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
