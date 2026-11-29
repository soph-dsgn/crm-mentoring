import { apiRequest } from './http'

export type OwnerRequestStatus = 'new' | 'in_progress' | 'done' | 'declined' | 'canceled'
export type OwnerRequestPriority = '' | 'low' | 'medium' | 'high'

export type OwnerRequestRead = {
  id: string
  title: string
  description: string
  priority: OwnerRequestPriority
  due_date: string | null
  status: OwnerRequestStatus
  resolution: string
  author_user_id: string
  author_name: string
  student_id: string | null
  group_id: string | null
  closed_at: string | null
  created_at: string
  updated_at: string
  version: number
}

export type OwnerRequestInput = {
  title: string
  description: string
  priority: OwnerRequestPriority
  due_date: string | null
  student_id: string | null
  group_id: string | null
}

export type OwnerRequestActivityRead = {
  id: string
  request_id: string
  author_user_id: string
  author_name: string
  kind: 'comment' | 'status'
  body: string
  from_status: OwnerRequestStatus | null
  to_status: OwnerRequestStatus | null
  created_at: string
}

const BASE = '/api/v1/owner-requests'
const encoded = (value: string) => encodeURIComponent(value)

export const ownerRequestsApi = {
  async listAll(signal?: AbortSignal): Promise<OwnerRequestRead[]> {
    const items: OwnerRequestRead[] = []
    let cursor: string | null = null
    do {
      const params = new URLSearchParams({ limit: '200' })
      if (cursor) params.set('cursor', cursor)
      const page: { items: OwnerRequestRead[]; next_cursor: string | null } = await apiRequest(`${BASE}?${params}`, { signal })
      items.push(...page.items)
      cursor = page.next_cursor
    } while (cursor)
    return items
  },
  create(payload: OwnerRequestInput) { return apiRequest<OwnerRequestRead>(BASE, { method: 'POST', body: payload }) },
  update(id: string, expectedVersion: number, payload: Partial<OwnerRequestInput>) {
    return apiRequest<OwnerRequestRead>(`${BASE}/${encoded(id)}`, { method: 'PATCH', body: { expected_version: expectedVersion, ...payload } })
  },
  transition(id: string, expectedVersion: number, status: OwnerRequestStatus, comment?: string) {
    return apiRequest<OwnerRequestRead>(`${BASE}/${encoded(id)}/transition`, { method: 'POST', body: { expected_version: expectedVersion, status, ...(comment ? { comment } : {}) } })
  },
  activity(id: string, signal?: AbortSignal) {
    return apiRequest<{ items: OwnerRequestActivityRead[] }>(`${BASE}/${encoded(id)}/activity`, { signal }).then(page => page.items)
  },
  comment(id: string, body: string) {
    return apiRequest<OwnerRequestActivityRead>(`${BASE}/${encoded(id)}/comments`, { method: 'POST', body: { body } })
  },
}
