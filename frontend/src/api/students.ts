import type { StudentCreateRequest, StudentListResponse, StudentRead, StudentSummary, StudentUpdateRequest, TeamOffers, WeeklySummary } from './contracts'
import { ApiError, apiRequest } from './http'

const studentPath = (id: string) => `/api/v1/students/${encodeURIComponent(id)}`
const rosterPath = (groupId: string) => `/api/v1/groups/${encodeURIComponent(groupId)}/students`

export { ApiError }

export const studentsApi = {
  teamOffers(signal?: AbortSignal) {
    return apiRequest<TeamOffers>('/api/v1/team/offers', { signal })
  },
  weeklySummary(signal?: AbortSignal) {
    return apiRequest<WeeklySummary>('/api/v1/me/weekly-summary', { signal })
  },
  listPage(groupId: string, query: { cursor?: string; limit?: number } = {}, signal?: AbortSignal) {
    const search = new URLSearchParams({ limit: String(query.limit ?? 100) })
    if (query.cursor) search.set('cursor', query.cursor)
    return apiRequest<StudentListResponse>(`${rosterPath(groupId)}?${search}`, { signal })
  },
  async listAll(groupId: string, signal?: AbortSignal) {
    const items: StudentSummary[] = []
    let cursor: string | undefined
    do {
      const page = await this.listPage(groupId, { cursor, limit: 100 }, signal)
      items.push(...page.items)
      cursor = page.next_cursor ?? undefined
    } while (cursor)
    return items
  },
  get(studentId: string, signal?: AbortSignal) {
    return apiRequest<StudentRead>(studentPath(studentId), { signal })
  },
  create(groupId: string, payload: StudentCreateRequest, signal?: AbortSignal) {
    // Without a group the student is created unassigned and placed into a group later.
    return apiRequest<StudentRead>(groupId ? rosterPath(groupId) : '/api/v1/students', { method: 'POST', body: payload, signal })
  },
  listUnassigned(signal?: AbortSignal) {
    return apiRequest<StudentListResponse>('/api/v1/students/unassigned', { signal })
  },
  update(studentId: string, payload: StudentUpdateRequest, signal?: AbortSignal) {
    return apiRequest<StudentRead>(studentPath(studentId), { method: 'PATCH', body: payload, signal })
  },
  transfer(studentId: string, targetGroupId: string, expectedVersion: number) {
    return apiRequest<StudentRead>(`${studentPath(studentId)}/transfer`, {
      method: 'POST', body: { target_group_id: targetGroupId, expected_version: expectedVersion },
    })
  },
  archive(studentId: string, expectedVersion: number, signal?: AbortSignal) {
    return apiRequest<StudentRead>(`${studentPath(studentId)}/archive`, { method: 'POST', body: { expected_version: expectedVersion }, signal })
  },
  restore(studentId: string, expectedVersion: number, signal?: AbortSignal) {
    return apiRequest<StudentRead>(`${studentPath(studentId)}/restore`, { method: 'POST', body: { expected_version: expectedVersion }, signal })
  },
}
