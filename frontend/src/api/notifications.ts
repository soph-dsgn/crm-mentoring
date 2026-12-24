import { apiRequest } from './http'

export type NotificationRead = {
  id: string
  kind: 'approval_sent' | 'approval_decided' | 'homework_submitted' | 'owner_request_created' | 'owner_request_status' | 'owner_request_comment' | 'student_taken' | string
  actor_user_id: string
  actor_name: string
  student_id: string | null
  student_name: string | null
  target_type: 'task' | 'homework' | 'owner_request' | 'student' | string
  target_id: string
  title: string
  details: Record<string, unknown>
  created_at: string
  read_at: string | null
}

type NotificationPage = { items: NotificationRead[]; next_cursor: string | null; unread_count: number }

export const notificationsApi = {
  list(signal?: AbortSignal) { return apiRequest<NotificationPage>('/api/v1/notifications?limit=30', { signal }) },
  unreadCount(signal?: AbortSignal) { return apiRequest<{ unread_count: number }>('/api/v1/notifications/unread-count', { signal }) },
  markRead(ids: string[]) { return apiRequest<{ unread_count: number }>('/api/v1/notifications/read', { method: 'POST', body: { ids } }) },
  markAllRead() { return apiRequest<{ unread_count: number }>('/api/v1/notifications/read', { method: 'POST', body: { all: true } }) },
}
