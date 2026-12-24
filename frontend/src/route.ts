import type { Page } from './types'
import type { ProfileTab } from './ProfilePage'

export type Route = { page: Page; groupsView: 'groups' | 'students'; groupId: string | null; studentId: string | null; tab: ProfileTab }

const PAGES: Page[] = ['homework', 'anya', 'prompts', 'accounts', 'migration', 'profile']
const TABS: ProfileTab[] = ['overview', 'strategy', 'homework', 'meetings', 'notes']
const base: Route = { page: 'overview', groupsView: 'groups', groupId: null, studentId: null, tab: 'overview' }

/**
 * Screens live in the hash: the server keeps serving one page, and object ids stay out of access logs.
 * Unknown addresses open «Мой день».
 */
export function parseRoute(hash: string): Route {
  let parts: string[]
  try { parts = hash.replace(/^#?\/?/, '').split('/').map(decodeURIComponent) } catch { return base }
  const [section, id = '', tab] = parts
  if (section === 'groups') return { ...base, page: 'strategies', groupId: id || null }
  if (section === 'students') return { ...base, page: 'strategies', groupsView: id ? 'groups' : 'students', studentId: id || null, tab: TABS.find(item => item === tab) ?? 'overview' }
  return { ...base, page: PAGES.find(item => item === section) ?? 'overview' }
}

export function routeHash({ page, groupsView, groupId, studentId, tab }: Route): string {
  if (page === 'overview') return '#/'
  if (page !== 'strategies') return `#/${page}`
  if (studentId) return `#/students/${encodeURIComponent(studentId)}${tab === 'overview' ? '' : `/${tab}`}`
  return groupId ? `#/groups/${encodeURIComponent(groupId)}` : `#/${groupsView}`
}
