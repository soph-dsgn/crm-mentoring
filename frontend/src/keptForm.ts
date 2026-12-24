import type { Group, StrategyTask, Student } from './types'

export type OpenForm = { modal: 'group'; group: Group } | { modal: 'student'; student: Student } | { modal: 'task'; task: StrategyTask }
type Kept = { userId: string; form: OpenForm | null; notes: [string, string][] }

// An expired session replaces the workspace with the login screen. What was being typed waits here,
// in memory only, for the same person to sign in again; anyone else never sees it.
let kept: Kept | null = null

export const keepForm = (next: Kept) => { kept = next.form || next.notes.length ? next : null }
export const forgetForm = () => { kept = null }
export const keptFormOf = (userId: string) => kept?.userId === userId ? kept : null
