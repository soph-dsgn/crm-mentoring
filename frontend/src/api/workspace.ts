import { apiRequest } from './http'
import type { ApprovalRead, HomeworkRead, MeetingRead, StrategyRead, StrategySectionRead, StrategyTaskRead } from './contracts'

export type WorkspaceStudentBundle = {
  student_id: string
  strategy: StrategyRead | null
  sections: StrategySectionRead[]
  tasks: StrategyTaskRead[]
  approvals: ApprovalRead[]
  meetings: MeetingRead[]
  homeworks: HomeworkRead[]
}

type WorkspacePage = { items: WorkspaceStudentBundle[]; next_cursor: string | null }

async function fetchAll(): Promise<Map<string, WorkspaceStudentBundle>> {
  const bundles = new Map<string, WorkspaceStudentBundle>()
  let cursor: string | null = null
  do {
    const params = new URLSearchParams({ limit: '100' })
    if (cursor) params.set('cursor', cursor)
    const page: WorkspacePage = await apiRequest(`/api/v1/workspace/students?${params}`)
    for (const item of page.items) bundles.set(item.student_id, item)
    cursor = page.next_cursor
  } while (cursor)
  return bundles
}

let inflight: Promise<Map<string, WorkspaceStudentBundle>> | null = null

/**
 * Strategies, meetings and homeworks of every visible student in a few paged requests.
 * Callers that ask at the same time share one request; callers drop results they no longer need.
 */
export function loadWorkspace(): Promise<Map<string, WorkspaceStudentBundle>> {
  if (!inflight) inflight = fetchAll().finally(() => { inflight = null })
  return inflight
}
