import { apiRequest } from './http'

export type StudentFileKind = 'resume' | 'portfolio' | 'other'

export type StudentFileRead = {
  id: string
  student_id: string
  kind: StudentFileKind
  tag: string
  filename: string
  content_type: string
  size_bytes: number
  stored_bytes: number
  sha256: string
  uploaded_by_user_id: string
  uploaded_by_name: string
  created_at: string
}

const encoded = (value: string) => encodeURIComponent(value)

export const studentFilesApi = {
  list(studentId: string, signal?: AbortSignal) {
    return apiRequest<{ items: StudentFileRead[] }>(`/api/v1/students/${encoded(studentId)}/files`, { signal }).then(page => page.items)
  },
  upload(studentId: string, file: File, kind: StudentFileKind, tag: string) {
    const params = new URLSearchParams({ filename: file.name, kind })
    if (tag) params.set('tag', tag)
    return apiRequest<StudentFileRead>(`/api/v1/students/${encoded(studentId)}/files?${params}`, {
      method: 'POST',
      body: file,
      headers: { 'Content-Type': 'application/octet-stream' },
    })
  },
  remove(fileId: string) { return apiRequest(`/api/v1/student-files/${encoded(fileId)}`, { method: 'DELETE' }) },
  contentUrl(fileId: string) { return `/api/v1/student-files/${encoded(fileId)}/content` },
}
