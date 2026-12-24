export type Stage = 'start' | 'training' | 'portfolio' | 'search'
export type TaskStatus = 'backlog' | 'progress' | 'done'
export type StudyStatus = 'not_started' | 'in_progress' | 'hold' | 'done'
export type ReviewStatus = 'none' | 'pending' | 'revision' | 'accepted'
export type ApprovalStatus = 'to_send' | 'sent' | 'reviewing' | 'revision' | 'approved'
export type HomeworkStatus = 'draft' | 'issued' | 'progress' | 'submitted' | 'revision' | 'accepted'
export type GroupStatus = 'backlog' | 'active' | 'completed' | 'archived'
export type Owner = 'Не назначен' | 'Софья' | 'Аня'

export interface Group {
  id: string; name: string; startsAt: string; endsAt: string; actualEndsAt: string;
  status: GroupStatus; statusBeforeArchive: Exclude<GroupStatus, 'archived'> | null;
  notes: string; createdAt: string; durationMonths?: number;
  serverBacked?: boolean; curatorId?: string; curatorName?: string; updatedAt?: string; version?: number
}
export type TaskPriority = '' | 'low' | 'medium' | 'high'
export type Position = 'product_ux_ui' | 'graphic_designer' | 'project_manager'
export interface StudentDocument { kind: 'portfolio' | 'resume'; url: string; tag: string }
export interface Student {
  id: string; groupId: string; name: string; age: number | null; photo: string; avatarIndex: number;
  birthDate?: string; positions?: Position[]; documents?: StudentDocument[];
  stage: Stage; stageKnown?: boolean; startsAt: string; level: string; desiredPosition: string; careerGoal: string;
  links: { figma: string; portfolio: string; resume: string; telegram: string; notion: string; responses: string };
  background: string; experience: string; strengths: string; growthAreas: string;
  difficulties: string; expectations: string; personalNotes: string;
  pointA: string; pointB: string; notes: string; strategyUpdatedAt: string; createdAt: string;
  portfolioReadyOn?: string; firstResponseOn?: string; offerOn?: string;
  serverBacked?: boolean; detailLoaded?: boolean; userId?: string | null; createdBy?: string | null; archivedAt?: string; updatedAt?: string; version?: number
}
export interface StrategyTask {
  id: string; studentId: string; title: string; description: string; stage: Stage; status: TaskStatus; owner: Owner;
  dueAt: string; url: string; comments: string; order: number; blocker: boolean; priority?: TaskPriority; createdAt: string; updatedAt: string;
  reviewStatus: ReviewStatus; approvalStatus: ApprovalStatus | null; approvalType: string; approvalSentAt: string; approvalComment: string;
  history: { at: string; label: string }[]
  sectionId: string; studyStatus: StudyStatus; period: string; sourceFile?: string
  materials: string[]; archivedAt?: string
  serverBacked?: boolean; strategyId?: string; version?: number; approvalId?: string; approvalVersion?: number; serverLinks?: Record<string,string>
}
export interface StrategySection { id: string; studentId: string; title: string; order: number; createdAt: string; serverBacked?: boolean; strategyId?: string; updatedAt?: string; version?: number }
export interface Meeting {
  id: string; studentId: string; date: string; title: string; summary: string; createdAt: string
  notes?: string; archivedAt?: string; updatedAt?: string; version?: number; serverBacked?: boolean
}
export interface HomeworkItem {
  taskId: string; title: string; description: string; url: string; materials?: string[]; dueAt: string; priority?: TaskPriority
  id?: string; links?: Record<string,string>; period?: string
}
export interface HomeworkHistory { id:string; eventType:string; fromStatus:HomeworkStatus|null; toStatus:HomeworkStatus|null; createdAt:string }
export interface Homework {
  id: string; studentId: string; title: string; text: string; items: HomeworkItem[]; status: HomeworkStatus; issuedAt: string; submittedAt: string; reviewedAt?: string; workUrl: string; comment: string; dueAt: string; createdAt: string; deletedAt?: string
  strategyId?: string; links?: Record<string,string>; submissionText?: string; submissionLinks?: Record<string,string>; archivedAt?: string; updatedAt?: string; version?: number; serverBacked?: boolean; history?: HomeworkHistory[]
}
export interface AppData { version: 3; groups: Group[]; students: Student[]; sections: StrategySection[]; tasks: StrategyTask[]; meetings: Meeting[]; homeworks: Homework[]; demo: boolean; demoRevision?: number; importConflicts?: string[] }
export type Page = 'overview' | 'strategies' | 'homework' | 'anya' | 'prompts' | 'accounts' | 'migration' | 'profile'
