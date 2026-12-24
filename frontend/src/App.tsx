import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { ClipboardTextIcon as ClipboardList, FileTextIcon as FileText, SquaresFourIcon as LayoutDashboard, MagnifyingGlassIcon as Search, SparkleIcon as Sparkles, UsersIcon as Users } from '@phosphor-icons/react'
import Select from './Select'
import PlanOverview from './PlanOverview'
import { GroupsPage, GroupDetailPage } from './GroupViews'
import ProfilePage, { type ProfileTab } from './ProfilePage'
import TaskDetail from './TaskDetail'
import TaskForm from './TaskForm'
import { hasTechnicalUntitledTitle } from './taskPresentation'
import { GroupForm, StudentForm, type StrategySource } from './Forms'
import { activeTasks, addCalendarMonths, emptyData, stageLabel, studentTasks, taskColumn, today, uid } from './data'
import type { AppData, ApprovalStatus, Group, GroupStatus, Homework, Meeting, Page, Stage, StrategySection, StrategyTask, Student, StudyStatus } from './types'
import HomeworkPage from './HomeworkPage'
import AnyaPage from './AnyaPage'
import OwnerRequestsPanel from './anya/OwnerRequestsPanel'
import { useOwnerRequests } from './anya/useOwnerRequests'
import { forgetForm, keepForm, keptFormOf, type OpenForm } from './keptForm'
import { ConfirmDialog, DeleteConfirmDialog, Dialog, NoticeDialog } from './Dialogs'
import StrategyImportDialog from './strategies/StrategyImportDialog'
import StrategyTemplateDialog, { SaveTemplateDialog } from './strategies/StrategyTemplateDialog'
import AccountMenu from './accounts/AccountMenu'
import NotificationsBell from './notifications/NotificationsBell'
import type { NotificationRead } from './api/notifications'
import BirthdayBanner from './BirthdayBanner'
import CommandPalette, { type PaletteCommand } from './CommandPalette'
import MyAccountPage from './accounts/MyAccountPage'
import { FlowBackground } from './FlowBackground'
import { useAuth, useCurrentUser } from './auth/authContext'
import { ChangePasswordForm } from './auth/AuthScreens'
import AccountAdminPage from './accounts/AccountAdminPage'
import StudentAccountPanel from './accounts/StudentAccountPanel'
import StudentFilesPanel from './files/StudentFilesPanel'
import { ToastRegion } from './Toasts'
import { useToasts } from './useToasts'
import { configureDelight, confetti, decorationAllowed } from './delight'
import { useServerGroupsStudents } from './groups/useServerGroupsStudents'
import { groupDatesError, canWriteGroup, canWriteStudent, groupStudentErrorMessage, serverDomainData } from './groups/groupStudentState'
import { ApiError } from './api/http'
import { authApi } from './api/auth'
import { parseRoute, routeHash } from './route'
import { useServerStrategies } from './strategies/useServerStrategies'
import { strategyErrorMessage, withServerStrategies } from './strategies/strategyState'
import { useServerLearning } from './learning/useServerLearning'
import { learningErrorMessage, withServerLearning } from './learning/learningState'
import { safeExternalUrl } from './safeExternalUrl'

const KnowledgePage = lazy(() => import('./KnowledgePage'))
// Owner-only, rarely opened: kept out of the initial bundle.
const MigrationPage = lazy(() => import('./migration/MigrationPage'))
type Modal = 'strategyImport' | 'strategyTemplate' | 'saveTemplate' | 'group' | 'student' | 'task' | 'taskDetail' | 'transfer' | 'password' | null
type ConfirmState = { title:string; description:string; confirmLabel:string; danger?:boolean; action:()=>void|Promise<void>; getErrorMessage?:(error:unknown)=>string }
const nav: { id: Page; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Мой день', icon: LayoutDashboard }, { id: 'strategies', label: 'Группы', icon: Users },
  { id: 'homework', label: 'Домашние задания', icon: ClipboardList }, { id: 'anya', label: 'Задачи Ани', icon: Sparkles },
  { id: 'prompts', label: 'Промпты', icon: FileText }
]
const extraPageLabels: Partial<Record<Page,string>> = { accounts: 'Аккаунты кураторов', migration: 'Перенос данных', profile: 'Мой профиль' }
const blankLinks = { figma: '', portfolio: '', resume: '', telegram: '', notion: '', responses: '' }
const newGroup = (): Group => ({ id: uid(), name: '', startsAt: today(), endsAt: '', actualEndsAt: '', status: 'backlog', statusBeforeArchive: null, notes: '', createdAt: new Date().toISOString() })
const newStudent = (groupId: string): Student => ({ id: uid(), groupId, name: '', age: null, photo: '', avatarIndex: -1, stage: 'start', startsAt: today(), level: '', desiredPosition: '', careerGoal: '', links: { ...blankLinks }, background: '', experience: '', strengths: '', growthAreas: '', difficulties: '', expectations: '', personalNotes: '', pointA: '', pointB: '', notes: '', strategyUpdatedAt: new Date().toISOString(), createdAt: new Date().toISOString() })
const newTask = (studentId: string, order: number, stage: Stage): StrategyTask => ({ id: uid(), studentId, title: '', description: '', stage, status: 'backlog', studyStatus:'not_started', sectionId:'', period:'', materials:[], owner: 'Не назначен', dueAt: '', url: '', comments: '', order, blocker: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), reviewStatus:'none', approvalStatus:null, approvalType:'', approvalSentAt:'', approvalComment:'', history:[] })
const learningUiError=(error:unknown)=>Object.assign(new Error(learningErrorMessage(error)),{cause:error})

const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA']

function App() {
  const currentUser = useCurrentUser()
  const { logout, changePassword, refreshCurrentUser } = useAuth()

  const [initialRoute] = useState(() => parseRoute(window.location.hash))
  const [page, setPage] = useState<Page>(initialRoute.page)
  const [groupsView,setGroupsView]=useState<'groups'|'students'>(initialRoute.groupsView)
  const [groupsFilter,setGroupsFilter]=useState<GroupStatus>('active')
  const [groupId, setGroupId] = useState<string | null>(initialRoute.groupId)
  const [studentId, setStudentId] = useState<string | null>(initialRoute.studentId)
  const [kept] = useState(() => keptFormOf(currentUser.id))
  const [modal, setModal] = useState<Modal>(kept?.form?.modal ?? null)
  const [transferGroupId, setTransferGroupId] = useState('')
  const [draftGroup, setDraftGroup] = useState<Group | null>(kept?.form?.modal === 'group' ? kept.form.group : null)
  const [draftStudent, setDraftStudent] = useState<Student | null>(kept?.form?.modal === 'student' ? kept.form.student : null)
  const [draftTask, setDraftTask] = useState<StrategyTask | null>(kept?.form?.modal === 'task' ? kept.form.task : null)
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null)
  const [focusedHomeworkId, setFocusedHomeworkId] = useState<string | null>(null)
  const [profileTab, setProfileTab] = useState<ProfileTab>(initialRoute.tab)
  const [returnPage,setReturnPage]=useState<Page|null>(null)
  const [studentBackToRoster,setStudentBackToRoster]=useState(false)

  const [profileNavigationKey,setProfileNavigationKey]=useState(0)
      const [searchOpen, setSearchOpen] = useState(false)

  const [confirmState,setConfirmState] = useState<ConfirmState|null>(null)
  const [notice,setNotice] = useState<{title:string;description:string}|null>(null)
  const toasts = useToasts()
  useEffect(() => configureDelight({ enabled: currentUser.preferences?.effects !== false }), [currentUser.preferences?.effects])
  const [logoutPending,setLogoutPending] = useState(false)
  const [formPending,setFormPending]=useState(false)
  const formPendingRef=useRef(false)
  const [formError,setFormError]=useState(kept?.form?'Сессия завершилась, но введённое сохранилось. Проверьте и сохраните ещё раз':'')

  const visibleNav = nav
  const serverDomain = useServerGroupsStudents(currentUser.id)
  const strategyDomain = useServerStrategies(currentUser.id,serverDomain.students)
  const ownerRequests = useOwnerRequests(currentUser.id)
  const [anyaTab, setAnyaTab] = useState<'requests'|'approvals'>('approvals')
  const [newStudentSource, setNewStudentSource] = useState<StrategySource>('crm')
  // Focus the quick-add field once, for the student just created with «Заполнить в CRM».
  const [quickFill, setQuickFill] = useState({ studentId: '', key: 0 })
  const [focusRequestId, setFocusRequestId] = useState<string | null>(null)
  const [requestCreateKey, setRequestCreateKey] = useState(0)
  const hotkeyNewTask = useRef<(() => void) | undefined>(undefined)
  // Easter eggs answer only an explicit action and stay silent when effects are off.
  const easterEgg = useRef<(title: string) => void>(() => undefined)
  easterEgg.current = title => { if (!decorationAllowed()) return; confetti(); toasts.show({ title }) }
  const logoClicks = useRef<number[]>([])
  const onLogoClick = () => {
    const now = Date.now()
    logoClicks.current = [...logoClicks.current.filter(at => now - at < 2000), now]
    if (logoClicks.current.length >= 5) { logoClicks.current = []; easterEgg.current('✨ Звёздочка довольна — спасибо, что заботитесь об учениках') }
  }
  const konami = useRef(0)
  // Ctrl+K (⌘K) and «/» open the palette, «N» starts a task in the open strategy. Single keys are
  // ignored while typing or when a dialog is open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyK') { event.preventDefault(); setSearchOpen(open => !open); return }
      const target = event.target as HTMLElement | null
      const typing = Boolean(target?.closest('input, textarea, select, [contenteditable="true"], [role="combobox"]'))
      if (typing || event.ctrlKey || event.metaKey || event.altKey || event.repeat || document.querySelector('[data-dialog-root]')) return
      konami.current = event.code === KONAMI[konami.current] ? konami.current + 1 : event.code === KONAMI[0] ? 1 : 0
      if (konami.current === KONAMI.length) { konami.current = 0; easterEgg.current('🎮 Секретный уровень открыт: +100 к терпению куратора') }
      if (event.key === '/' || (event.code === 'Slash' && !event.shiftKey)) { event.preventDefault(); setSearchOpen(true) }
      else if (event.code === 'KeyN' && !event.shiftKey && hotkeyNewTask.current) { event.preventDefault(); hotkeyNewTask.current() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const learningDomain = useServerLearning(currentUser.id,serverDomain.students,strategyDomain.strategies,strategyDomain.refreshStudent)
  const domainData = useMemo<AppData>(() => withServerLearning(withServerStrategies(serverDomainData(emptyData(),serverDomain.groups,serverDomain.students),strategyDomain.sections,strategyDomain.tasks),learningDomain.meetings,learningDomain.homeworks), [serverDomain.groups, serverDomain.students, strategyDomain.sections, strategyDomain.tasks, learningDomain.meetings, learningDomain.homeworks])

  useEffect(() => { if ((page === 'accounts' || page === 'migration') && !currentUser.is_owner) setPage('overview') }, [currentUser.is_owner, page])

  const student = domainData.students.find(item => item.id === studentId)
  const group = domainData.groups.find(item => item.id === (student?.groupId ?? groupId))
  const focusedTask = domainData.tasks.find(t => t.id === focusedTaskId) ?? null
  const focusedStudent = domainData.students.find(s=>s.id===focusedTask?.studentId)
  const focusedGroup = domainData.groups.find(g=>g.id===focusedStudent?.groupId)
  const focusedHomework = focusedTask ? domainData.homeworks.filter(homework=>!homework.deletedAt&&homework.items.some(item=>item.taskId===focusedTask.id)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).find(homework=>focusedTask.reviewStatus==='pending'?homework.status==='submitted':focusedTask.reviewStatus==='revision'?homework.status==='revision':true) : undefined
  const assignableGroups = domainData.groups.filter(item => item.status !== 'archived' && canWriteGroup(currentUser,item))
  // A student without a group can be assigned by whoever may edit them; a grouped one moves between writable groups.
  const transferGroups = !student ? [] : !student.groupId
    // Students without a group are visible to every curator, and any of them may take one into their own group.
    ? (student.serverBacked ? assignableGroups : [])
    : group && group.status !== 'archived' && canWriteGroup(currentUser,group) ? assignableGroups.filter(item => item.id !== group.id) : []
  const transferStudent = async () => {
    if (!student || !transferGroupId || formPendingRef.current) return
    formPendingRef.current = true
    setFormPending(true)
    setFormError('')
    try {
      const saved = await serverDomain.transferStudent(student, transferGroupId)
      setGroupId(saved.groupId)
      setModal(null)
    } catch (error) {
      setFormError(groupStudentErrorMessage(error))
      if (error instanceof ApiError && [403,404,409].includes(error.status)) void serverDomain.load()
    } finally {
      formPendingRef.current = false
      setFormPending(false)
    }
  }
  const currentTasks = student ? domainData.tasks.filter(task=>task.studentId===student.id) : []
  const activeGroups = domainData.groups.filter(g => g.status === 'active')

  // Derived queues are memoised and use id lookups, so opening a dialog or typing does not
  // rescan every task against every student and group.
  const activeStudentIds = useMemo(() => {
    const activeGroupIds = new Set(domainData.groups.filter(g => g.status === 'active').map(g => g.id))
    return new Set(domainData.students.filter(s => !s.archivedAt && activeGroupIds.has(s.groupId)).map(s => s.id))
  }, [domainData.groups, domainData.students])
  const tasksInActiveGroups = useMemo(() => activeTasks(domainData.tasks).filter(t => activeStudentIds.has(t.studentId)), [activeStudentIds, domainData.tasks])
  // Queue pages refresh the whole workspace; repeated clicks within the interval reuse it.
  // Queues change in other people's sessions: refresh on every visit, never two loads at once.
  const queueRefreshing = useRef(false)
  // Reset on each visit to «Задачи Ани»; set once the tab is picked automatically or by the user.
  const anyaTabChosen = useRef(false)
  // Each finished queue refresh bumps the version; the hub waits for the refresh started on entry.
  const [queueVersion, setQueueVersion] = useState(0)
  const anyaWaitsFor = useRef(0)
  const openPage = (next: Page) => { if(next==='anya'&&page!=='anya'){anyaTabChosen.current=false;anyaWaitsFor.current=queueVersion+1}if(next==='overview'||next==='strategies'||next==='anya'||next==='homework'){setGroupId(null);setStudentId(null)}if((next==='anya'||next==='homework'||next==='strategies'||next==='overview')&&!queueRefreshing.current){queueRefreshing.current=true;void Promise.allSettled([serverDomain.load(),strategyDomain.load(),learningDomain.load(),ownerRequests.load()]).finally(()=>{queueRefreshing.current=false;setQueueVersion(version=>version+1)})}setPage(next); setReturnPage(null); setSearchOpen(false) }
  const openGroup = (id: string) => { setReturnPage(page==='strategies'?returnPage:page);setPage('strategies'); setGroupId(id); setStudentId(null);if(serverDomain.groups.some(item=>item.id===id))void serverDomain.refreshGroup(id).catch(error=>setNotice({title:'Не удалось обновить группу',description:groupStudentErrorMessage(error)})) }
  const openStudent = (id: string, tab: ProfileTab = 'overview', homeworkId: string | null = null) => { setQuickFill(current=>({...current,studentId:''}));const s = domainData.students.find(v => v.id === id); if (!s) return;if(page!=='strategies')setStudentBackToRoster(false);setReturnPage(page==='strategies'?returnPage:page); setPage('strategies'); setGroupId(s.groupId); setStudentId(id); setProfileTab(tab); setFocusedHomeworkId(homeworkId);setProfileNavigationKey(key=>key+1);void Promise.all([serverDomain.refreshStudent(id),strategyDomain.refreshStudent(id),learningDomain.refreshStudent(id)]).catch(error=>setNotice({title:'Не удалось обновить профиль',description:error instanceof ApiError?learningErrorMessage(error):groupStudentErrorMessage(error)})) }

  const returnToSource=()=>{if(!returnPage)return;setPage(returnPage);setStudentId(null);setGroupId(null);setReturnPage(null);setStudentBackToRoster(false);setModal(null)}
  const openTask = (id: string) => {const task=domainData.tasks.find(item=>item.id===id);if(!task)return;openStudent(task.studentId,'strategy');setFocusedTaskId(id);setModal('taskDetail');void strategyDomain.loadHistory(task).catch(error=>setNotice({title:'Не удалось загрузить историю задачи',description:strategyErrorMessage(error)}))}
  const openReview = (id: string) => { const serverHomework=domainData.homeworks.find(h=>h.id===id&&!h.deletedAt);if(serverHomework){openStudent(serverHomework.studentId,'homework',id)} }
  const handleMutationError=(error:unknown)=>{if(error instanceof ApiError&&error.status===409){setFormError('Данные изменились в другой сессии. Скопируйте свои правки и откройте актуальную версию перед повторным сохранением');return}setFormError(groupStudentErrorMessage(error));if(error instanceof ApiError&&[403,404].includes(error.status))void serverDomain.load()}
  const saveGroup = async () => { if (!draftGroup?.name.trim()||formPendingRef.current) return;const prepared={...draftGroup,endsAt:draftGroup.durationMonths?addCalendarMonths(draftGroup.startsAt,draftGroup.durationMonths):draftGroup.endsAt};const datesError=groupDatesError(prepared);if(datesError){setFormError(datesError);return}formPendingRef.current=true;setFormPending(true);setFormError('');try{const existing=Boolean(prepared.serverBacked);const saved=await serverDomain.saveGroup(prepared);setModal(null);if(!existing){setGroupsView('groups');setGroupsFilter(saved.status);openGroup(saved.id)}}catch(error){handleMutationError(error)}finally{formPendingRef.current=false;setFormPending(false)} }
  const setGroupStatus = async (target: Group, status: GroupStatus) => { try { await serverDomain.changeGroupStatus(target,status) } catch(error) { setNotice({title:'Не удалось изменить статус группы',description:groupStudentErrorMessage(error)});throw error } }
  const saveStudent = async () => { if (!draftStudent?.name.trim()||formPendingRef.current) return;formPendingRef.current=true;setFormPending(true);setFormError('');try{const existing=Boolean(draftStudent.serverBacked);const saved=await serverDomain.saveStudent(draftStudent);setModal(null);if(!existing){setPage('strategies');setGroupId(saved.groupId);setStudentId(saved.id);setProfileTab('strategy');setProfileNavigationKey(key=>key+1);if(newStudentSource==='notion')setModal('strategyImport');else if(newStudentSource==='template')setModal('strategyTemplate');else setQuickFill(current=>({studentId:saved.id,key:current.key+1}))}else toasts.show({title:'Профиль сохранён',description:saved.name})}catch(error){handleMutationError(error)}finally{formPendingRef.current=false;setFormPending(false)} }
  const quickAddTasks = async (sectionId: string, titles: string[]) => {
    if (!student) return
    // Positions are unique per section, archived tasks included: continue after the last one.
    const base = Math.max(-1, ...domainData.tasks.filter(task => task.studentId === student.id && task.sectionId === sectionId).map(task => task.order)) + 1
    for (const [index, title] of titles.entries()) await strategyDomain.createTask({ ...newTask(student.id, base + index, student.stage), title, sectionId })
  }
  // A notification leads straight to its object: the task, the homework review or the request card.
  const openNotification = (item: NotificationRead) => {
    if (item.target_type === 'owner_request') {
      openPage('anya')
      anyaTabChosen.current = true
      setAnyaTab('requests')
      setFocusRequestId(item.target_id)
    } else if (item.target_type === 'homework') {
      if (domainData.homeworks.some(homework => homework.id === item.target_id)) openReview(item.target_id)
      else if (item.student_id) openStudent(item.student_id, 'homework', item.target_id)
    } else if (item.target_type === 'student') {
      if (domainData.students.some(student => student.id === item.target_id)) openStudent(item.target_id)
      else setNotice({ title: 'Профиль недоступен', description: 'Ученик теперь в группе другого куратора' })
    } else if (item.target_type === 'task') {
      if (domainData.tasks.some(task => task.id === item.target_id)) openTask(item.target_id)
      else if (item.student_id) openStudent(item.student_id, 'strategy')
    }
  }
  const saveFocus = async (taskIds: string[]) => {
    const now = new Date()
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    try { await authApi.updateMe({ preferences: { focus: { day, task_ids: taskIds } } }); await refreshCurrentUser() }
    catch (error) { toasts.show({ title: 'Не удалось сохранить фокус дня', description: error instanceof Error ? error.message : undefined, tone: 'error' }); throw error }
  }
  // A finished stage is a small celebration; reaching «04. Отклики» gets confetti.
  const celebrateStage=(before:Student|undefined,after:Student)=>{if(!before||before.stage===after.stage||after.stageKnown===false)return;toasts.show({title:'Этап пройден ✨',description:`${after.name} → ${stageLabel(after.stage)}`});if(after.stage==='search')confetti()}
  const patchStudent = (patch: Partial<Student>) => { if (!student) return;void serverDomain.saveStudent({...student,...patch}).catch(error=>setNotice({title:'Не удалось сохранить профиль',description:groupStudentErrorMessage(error)})) }
  const addMeeting = async (meeting: Meeting) => {try{await learningDomain.createMeeting(meeting.studentId,{date:meeting.date,title:meeting.title.trim(),summary:meeting.summary,notes:meeting.notes??''})}catch(error){throw learningUiError(error)} }
  const updateMeeting = async (meeting:Meeting) => {try{await learningDomain.updateMeeting(meeting,{date:meeting.date,title:meeting.title.trim(),summary:meeting.summary,notes:meeting.notes??''})}catch(error){throw learningUiError(error)} }
  const deleteMeeting = async (id: string) => {const meeting=domainData.meetings.find(item=>item.id===id);if(!meeting)return;try{const next=await learningDomain.setMeetingArchived(meeting,true);toasts.show({title:'Встреча в архиве',description:meeting.title,undo:()=>learningDomain.setMeetingArchived(next,false),undoError:learningErrorMessage})}catch(error){throw learningUiError(error)} }
  const restoreMeeting=async(id:string)=>{const meeting=domainData.meetings.find(item=>item.id===id);if(!meeting)return;try{await learningDomain.setMeetingArchived(meeting,false)}catch(error){setNotice({title:'Не удалось восстановить встречу',description:learningErrorMessage(error)})}}
  const saveTask = async () => {
    if (!draftTask?.title.trim()) return
    if (formPendingRef.current) return
    formPendingRef.current = true
    setFormPending(true)
    setFormError('')
    try {
      await (draftTask.serverBacked ? strategyDomain.updateTask(draftTask) : strategyDomain.createTask(draftTask))
      setModal(null)
      toasts.show({title:draftTask.serverBacked?'Задача сохранена':'Задача добавлена',description:draftTask.title.trim()})
    } catch (error) {
      setFormError(strategyErrorMessage(error))
    } finally {
      formPendingRef.current = false
      setFormPending(false)
    }
  }

  const changeStudyStatus = (id:string,studyStatus:StudyStatus) => { const task=domainData.tasks.find(item=>item.id===id);if(task)void strategyDomain.changeStatus(task,studyStatus).then(()=>{if(studyStatus==='done'){const before=domainData.students.find(item=>item.id===task.studentId);void serverDomain.refreshStudent(task.studentId).then(after=>celebrateStage(before,after)).catch(()=>undefined)}}).catch(error=>setNotice({title:'Не удалось изменить статус',description:strategyErrorMessage(error)})) }
  const addSection = async (title: string) => {
    if (student) await strategyDomain.createSection(student.id,title)
  }
  const renameSection = async (id: string, title: string) => {
    const section = domainData.sections.find(item => item.id === id)
    if (section) await strategyDomain.renameSection(section,title)
  }
  const deleteSection = async (id: string) => {
    const section = domainData.sections.find(item => item.id === id)
    if (section) await strategyDomain.removeSection(section)
  }
  const changeSection = (id: string, sectionId: string) => {
    const task = domainData.tasks.find(item => item.id === id)
    if (task) void strategyDomain.moveTask(task, sectionId).catch(error=>setNotice({title:'Не удалось переместить задачу',description:strategyErrorMessage(error)}))
  }
  const createHomework = async (taskIds: string[], title: string, text: string):Promise<string> => { if (!student || !taskIds.length) return '';try{return (await learningDomain.createHomework(student.id,{title:title.trim()||'Домашнее задание',description:text,task_ids:taskIds,links:{},due_at:null})).id}catch(error){throw learningUiError(error)} }
  const updateHomework = async (id: string, patch: Partial<Homework>) => {const homework=domainData.homeworks.find(item=>item.id===id);if(!homework)return;try{let current=homework;if((patch.title!==undefined||patch.text!==undefined||patch.dueAt!==undefined||patch.links!==undefined)&&homework.status==='draft')current=await learningDomain.updateHomework(homework,{...(patch.title!==undefined?{title:patch.title}:{}),...(patch.text!==undefined?{description:patch.text}:{}),...(patch.dueAt!==undefined?{due_at:patch.dueAt||null}:{}),...(patch.links!==undefined?{links:patch.links}:{})});if(patch.status&&patch.status!==current.status){const submissionUrl=safeExternalUrl(patch.workUrl??current.workUrl);await learningDomain.transitionHomework(current,{status:patch.status,...(patch.status==='submitted'?{submission_text:patch.submissionText??current.submissionText??'',submission_links:submissionUrl?{work:submissionUrl}:{}}:{}),...(['revision','accepted'].includes(patch.status)?{curator_feedback:patch.comment??current.comment}:{})});if(patch.status==='accepted'){confetti();const before=domainData.students.find(item=>item.id===current.studentId);void serverDomain.refreshStudent(current.studentId).then(after=>celebrateStage(before,after)).catch(()=>undefined)}}}catch(error){throw learningUiError(error)} }
  const deleteHomework = async (id:string) => {const homework=domainData.homeworks.find(item=>item.id===id);if(!homework)return;try{const next=await learningDomain.setHomeworkArchived(homework,true);toasts.show({title:'ДЗ в архиве',description:homework.title,undo:()=>learningDomain.setHomeworkArchived(next,false),undoError:learningErrorMessage})}catch(error){throw learningUiError(error)} }
  const restoreHomework=async(id:string)=>{const homework=domainData.homeworks.find(item=>item.id===id);if(!homework)return;try{await learningDomain.setHomeworkArchived(homework,false)}catch(error){throw learningUiError(error)} }
  const loadHomeworkHistory=async(id:string)=>{const homework=domainData.homeworks.find(item=>item.id===id);if(!homework)return;try{await learningDomain.loadHomeworkHistory(homework)}catch(error){throw learningUiError(error)}}
  const setApproval = async (id: string, status: ApprovalStatus, comment?:string) => {const task=domainData.tasks.find(item=>item.id===id);if(!task)return;try{await strategyDomain.transitionApproval(task,status,comment)}catch(error){setNotice({title:'Не удалось изменить согласование',description:strategyErrorMessage(error)});if(error instanceof ApiError&&[403,404].includes(error.status)){strategyDomain.evictStudent(task.studentId);void serverDomain.load()}} }
  // A second click before the first move is saved would send outdated versions.
  const ordering = useRef(false)
  const moveOrder = (task: StrategyTask, delta: number) => {if(ordering.current)return;ordering.current=true;void strategyDomain.reorderTasks(task,delta).finally(()=>{ordering.current=false}).catch(error=>setNotice({title:'Не удалось изменить порядок задач',description:strategyErrorMessage(error)})) }
  const moveSection=(section:StrategySection,delta:number)=>{if(!section.serverBacked||ordering.current)return;const ordered=domainData.sections.filter(item=>item.studentId===section.studentId).sort((a,b)=>a.order-b.order);const index=ordered.findIndex(item=>item.id===section.id);const target=ordered[index+delta];if(!target)return;[ordered[index],ordered[index+delta]]=[ordered[index+delta],ordered[index]];ordering.current=true;void strategyDomain.reorderSections(section.studentId,ordered).finally(()=>{ordering.current=false}).catch(error=>setNotice({title:'Не удалось изменить порядок разделов',description:strategyErrorMessage(error)}))}
  // The address follows the screen, so F5, «Назад» and a copied link lead to the same place.
  const [urlVisit, setUrlVisit] = useState(1)
  const handledVisit = useRef(0)
  const replaceUrl = useRef(false)
  useEffect(() => {
    const next = routeHash({ page, groupsView, groupId, studentId, tab: profileTab })
    const replace = replaceUrl.current
    replaceUrl.current = false
    if (next === (window.location.hash || '#/')) return
    window.history[replace ? 'replaceState' : 'pushState'](null, '', next)
  }, [page, groupsView, groupId, studentId, profileTab])
  const visitUrl = useRef<() => void>(() => undefined)
  visitUrl.current = () => {
    const route = parseRoute(window.location.hash)
    openPage(route.page)
    setModal(null)
    // An object page says nothing about the list: keep the view the curator had.
    if (!route.groupId && !route.studentId) setGroupsView(route.groupsView)
    setGroupId(route.groupId)
    setStudentId(route.studentId)
    setProfileTab(route.tab)
    setFocusedHomeworkId(null)
    setStudentBackToRoster(false)
    setUrlVisit(visit => visit + 1)
  }
  useEffect(() => {
    const onPopState = () => visitUrl.current()
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
  // An address opened directly brings only an id: load the object, or explain that it is unavailable.
  useEffect(() => {
    if (serverDomain.status !== 'ready' || handledVisit.current === urlVisit) return
    handledVisit.current = urlVisit
    if (page !== 'strategies' || (!studentId && !groupId)) return
    if (studentId ? student : group) {
      const refresh = student ? Promise.all([serverDomain.refreshStudent(student.id), strategyDomain.refreshStudent(student.id), learningDomain.refreshStudent(student.id)]) : serverDomain.refreshGroup(groupId!)
      void Promise.resolve(refresh).catch(error => setNotice({ title: 'Не удалось обновить данные', description: error instanceof ApiError ? learningErrorMessage(error) : groupStudentErrorMessage(error) }))
      return
    }
    replaceUrl.current = true
    setStudentId(null)
    setGroupId(null)
    setNotice({ title: studentId ? 'Профиль недоступен' : 'Группа недоступна', description: 'Ссылка устарела, или у вас нет доступа' })
  }, [group, groupId, learningDomain, page, serverDomain, strategyDomain, student, studentId, urlVisit])
  // The next person to sign in on this computer starts from «Мой день», not from this address.
  const signingOut = useRef(false)
  const signOut = () => { signingOut.current = true; return logout().then(() => window.history.replaceState(null, '', '#/'), error => { signingOut.current = false; throw error }) }
  const notesDrafts = useRef(new Map<string, string>(kept?.notes))
  const openForm = useRef<OpenForm | null>(null)
  openForm.current = modal === 'group' && draftGroup ? { modal, group: draftGroup } : modal === 'student' && draftStudent ? { modal, student: draftStudent } : modal === 'task' && draftTask ? { modal, task: draftTask } : null
  // The workspace unmounts when the session expires: keep the open form for the next sign-in.
  useEffect(() => {
    forgetForm()
    const notes = notesDrafts.current
    return () => { if (!signingOut.current) keepForm({ userId: currentUser.id, form: openForm.current, notes: [...notes] }) }
  }, [currentUser.id])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (notesDrafts.current.size) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  const removeGroup = (g: Group) => { setConfirmState({title:'Переместить группу в архив?',description:`Группа «${g.name}» и её состав сохранятся. Группу можно будет восстановить`,confirmLabel:'Переместить в архив',action:async()=>{const next=await serverDomain.changeGroupStatus(g,'archived');toasts.show({title:'Группа в архиве',description:g.name,undo:()=>serverDomain.changeGroupStatus(next,g.status),undoError:groupStudentErrorMessage})},getErrorMessage:groupStudentErrorMessage}) }
  const removeStudent = (s: Student) => {setConfirmState({title:'Переместить профиль в архив?',description:`Профиль «${s.name}», аккаунт и учебная история сохранятся`,confirmLabel:'Переместить в архив',action:async()=>{const next=await serverDomain.setStudentArchived(s,true);toasts.show({title:'Профиль в архиве',description:s.name,undo:()=>serverDomain.setStudentArchived(next,false),undoError:groupStudentErrorMessage})},getErrorMessage:groupStudentErrorMessage}) }
  const restoreStudent=(s:Student)=>setConfirmState({title:'Восстановить профиль?',description:`Профиль «${s.name}» снова появится среди активных`,confirmLabel:'Восстановить',action:async()=>{await serverDomain.setStudentArchived(s,false)},getErrorMessage:groupStudentErrorMessage})
  const deleteTaskForever = (task: StrategyTask) => setConfirmState({title:'Удалить задачу навсегда?',description:`«${task.title}» и её история удалятся без возможности восстановления`,confirmLabel:'Удалить навсегда',danger:true,action:async()=>{await strategyDomain.deleteTask(task);setModal(null)},getErrorMessage:strategyErrorMessage})
  const removeTask = (task: StrategyTask) => {
    // Archiving is reversible, so it happens at once and the toast offers to undo it.
    const restoring=Boolean(task.archivedAt)
    void strategyDomain.setTaskArchived(task,!restoring).then(next=>{setModal(null);toasts.show(restoring?{title:'Задача восстановлена',description:task.title}:{title:'Задача в архиве',description:task.title,undo:()=>strategyDomain.setTaskArchived(next,false),undoError:strategyErrorMessage})}).catch(error=>setNotice({title:restoring?'Не удалось восстановить задачу':'Не удалось переместить задачу в архив',description:strategyErrorMessage(error)}))
  }

  const completeCutover=async()=>{setGroupId(null);setStudentId(null);setModal(null);await Promise.allSettled([serverDomain.load(),strategyDomain.load(),learningDomain.load()])}

  const attention = useMemo(() => domainData.students.filter(s => !s.archivedAt && domainData.groups.some(g => g.id === s.groupId && g.status === 'active')).map(s => {
    const tasks = studentTasks(domainData, s.id)
    const blockers = tasks.filter(t => t.blocker && taskColumn(t) !== 'done').length
    const stale = Date.now() - new Date(s.strategyUpdatedAt).getTime() > 14 * 86400000
    return { student: s, blockers, stale }
  }).filter(x => x.blockers || x.stale).sort((a,b) => (b.blockers + Number(b.stale)) - (a.blockers + Number(a.stale))), [domainData])
  const upcoming = useMemo(() => tasksInActiveGroups.filter(t => t.studyStatus === 'in_progress').sort((a,b) => a.order-b.order), [tasksInActiveGroups])
  // Badges show what waits for this user: Anya reviews handed-over tasks, curators fix returned ones.
  const writableStudentIds = useMemo(() => new Set(domainData.students.filter(item=>canWriteStudent(currentUser,item,domainData.groups)).map(item=>item.id)), [currentUser, domainData.groups, domainData.students])
  const anyaApprovalsPending = domainData.tasks.filter(task=>!task.archivedAt&&(currentUser.is_owner?task.approvalStatus==='sent':task.approvalStatus==='revision'&&writableStudentIds.has(task.studentId))).length
  const anyaRequestsPending = ownerRequests.items.filter(item=>currentUser.is_owner?item.status==='new':item.status==='new'||item.status==='in_progress').length
  // Pick the hub tab once per visit, after the entry refresh; never switch under the user afterwards.
  useEffect(() => {
    if (page !== 'anya' || anyaTabChosen.current || queueVersion < anyaWaitsFor.current || ownerRequests.status !== 'ready' || strategyDomain.status !== 'ready') return
    anyaTabChosen.current = true
    setAnyaTab(anyaApprovalsPending || !anyaRequestsPending ? 'approvals' : 'requests')
  }, [anyaApprovalsPending, anyaRequestsPending, ownerRequests.status, page, queueVersion, strategyDomain.status])
  const navBadges = useMemo<Partial<Record<Page,number>>>(() => ({
    anya: anyaApprovalsPending+(currentUser.is_owner?anyaRequestsPending:0),
    homework: domainData.homeworks.filter(item=>item.status==='submitted'&&!item.deletedAt&&writableStudentIds.has(item.studentId)).length,
  }), [anyaApprovalsPending, anyaRequestsPending, currentUser.is_owner, domainData.homeworks, writableStudentIds])
  const birthdayStudents = useMemo(() => domainData.students.filter(item=>writableStudentIds.has(item.id)), [domainData.students, writableStudentIds])
  const domainPage=page==='overview'||page==='homework'||(page==='strategies')
  const canCreateGroups=currentUser.role==='admin'&&currentUser.is_active&&!currentUser.must_change_password
  const currentGroupWritable=Boolean(group&&(!group.serverBacked||canWriteGroup(currentUser,group)))
  const currentStudentWritable=Boolean(student&&(!student.serverBacked||canWriteStudent(currentUser,student,domainData.groups)))
  const canStartTask=Boolean(page==='strategies'&&student&&currentStudentWritable&&!student.archivedAt)
  useEffect(()=>{hotkeyNewTask.current=canStartTask?()=>startNewTask():undefined})
  const startNewTask=(sectionId?:string)=>{if(!student)return; const order=Math.max(-1,...currentTasks.filter(task=>!sectionId||task.sectionId===sectionId).map(task=>task.order))+1;setFormError('');setDraftTask({...newTask(student.id,order,student.stage),sectionId:sectionId||''});setModal('task') }
  const focusedTaskWritable=Boolean(focusedTask&&(!focusedTask.serverBacked||focusedStudent&&canWriteStudent(currentUser,focusedStudent,domainData.groups)))
  const openRequest=(id:string|null)=>{openPage('anya');anyaTabChosen.current=true;setAnyaTab('requests');if(id)setFocusRequestId(id);else setRequestCreateKey(key=>key+1)}
  const paletteCommands:PaletteCommand[]=[
    ...(canStartTask?[{id:'new-task',label:'Новая задача',hint:`В стратегию: ${student?.name??''} · N`,run:()=>startNewTask()}]:[]),
    ...(canCreateGroups?[{id:'new-student',label:'Новый ученик',run:()=>{setFormError('');setNewStudentSource('crm');setDraftStudent(newStudent(group&&currentGroupWritable?group.id:''));setModal('student')}},{id:'new-group',label:'Новая группа',run:()=>{setFormError('');setDraftGroup(newGroup());setModal('group')}}]:[]),
    ...(currentUser.role==='admin'?[{id:'new-request',label:'Задача Ане',hint:'Поручить задачу владельцу',run:()=>openRequest(null)}]:[]),
    ...visibleNav.map(item=>({id:`page-${item.id}`,label:item.label,hint:'Раздел',run:()=>openPage(item.id)})),
    {id:'page-profile',label:'Мой профиль',hint:'Раздел',run:()=>openPage('profile')},
  ]
  const editGroup=async(target:Group)=>{setFormError('');try{const detail=target.serverBacked?await serverDomain.refreshGroup(target.id):target;setDraftGroup({...detail});setModal('group')}catch(error){setNotice({title:'Не удалось открыть редактирование',description:groupStudentErrorMessage(error)})}}
  const editStudent=async(target:Student)=>{setFormError('');try{const detail=target.serverBacked?await serverDomain.refreshStudent(target.id):target;setDraftStudent({...detail,links:{...detail.links}});setModal('student')}catch(error){setNotice({title:'Не удалось открыть редактирование',description:groupStudentErrorMessage(error)})}}
  return <div className={`app-shell ${page === 'overview' ? 'overview-shell' : ''}`}>
    <FlowBackground className="app-flow-background"/>
    <header className="workspace-toolbar">
      <div className="workspace-toolbar-left"><button className="brand-logo" aria-label="Кураторская — Мой день" title="Мой день" onClick={() => { openPage('overview'); onLogoClick() }}><img src="/brand-star.svg" width="28" height="28" alt=""/><span>Кураторская</span></button></div>
      <nav className="toolbar-nav" aria-label="Основная навигация">{visibleNav.map(({ id, label, icon: Icon }) => { const badge=navBadges[id]; return <button key={id} className={page === id ? 'active' : ''} aria-current={page===id?'page':undefined} onClick={() => openPage(id)}><Icon size={17}/><span>{label}</span>{badge?<i className="toolbar-badge" aria-label={`требуют действия: ${badge}`}>{badge}</i>:null}</button> })}</nav>
      <div className="workspace-toolbar-right"><button className="toolbar-icon" aria-label="Поиск и команды" aria-keyshortcuts="Control+K /" title="Поиск и команды · Ctrl+K" onMouseDown={event => event.preventDefault()} onClick={() => setSearchOpen(v => !v)}><Search size={16} weight="regular"/></button><NotificationsBell userId={currentUser.id} onOpen={openNotification}/><AccountMenu user={currentUser} logoutPending={logoutPending} onOpen={target => openPage(target)} onLogout={() => { setLogoutPending(true); void signOut().catch(() => setNotice({title:'Не удалось выйти',description:'Сессия остаётся активной. Проверьте соединение с сервером и повторите попытку'})).finally(() => setLogoutPending(false)) }}/></div>
      <AnimatePresence initial={false}>{searchOpen && <CommandPalette key="search" data={domainData} requests={ownerRequests.items} commands={paletteCommands} onStudent={id => openStudent(id)} onGroup={openGroup} onTask={openTask} onHomework={openReview} onRequest={openRequest} onClose={() => setSearchOpen(false)}/>}</AnimatePresence>
    </header>
    <main className={`main ${page === 'overview' ? 'overview-main' : ''}`}>
      <div className="content"><div className="page-motion">
        <BirthdayBanner students={birthdayStudents} onOpen={id=>openStudent(id)}/>
        {domainPage&&(serverDomain.status==='loading'||(page==='overview'&&strategyDomain.status==='loading'))&&<div className="account-state" role="status"><span className="account-spinner"/>Загружаем группы, профили и стратегии…</div>}
        {domainPage&&serverDomain.status==='error'&&<div className="account-state account-state-error" role="alert"><strong>Не удалось загрузить группы и профили</strong><p>{groupStudentErrorMessage(serverDomain.error)}</p><button className="btn secondary" onClick={()=>void serverDomain.load()}>Повторить</button></div>}
        {page==='overview'&&strategyDomain.status==='error'&&<div className="account-state account-state-error" role="alert"><strong>Не удалось загрузить стратегии</strong><p>{strategyErrorMessage(strategyDomain.error)}</p><button className="btn secondary" onClick={()=>void strategyDomain.load()}>Повторить</button></div>}
        {page === 'overview'&&serverDomain.status==='ready'&&strategyDomain.status==='ready' && <PlanOverview showGreeting={currentUser.preferences?.greeting!==false} showWeeklySummary={currentUser.preferences?.weekly_summary!==false} focus={currentUser.preferences?.focus} onFocus={saveFocus} userName={currentUser.display_name||currentUser.login} currentUserId={currentUser.id} isOwner={currentUser.is_owner} data={domainData} canLaunch={group=>canWriteGroup(currentUser,group)} activeGroups={activeGroups} tasks={tasksInActiveGroups} attention={attention} upcoming={upcoming} onGroup={openGroup} onStudent={openStudent} onTask={openTask} onReview={openReview} onNewGroup={() => { setFormError('');setDraftGroup(newGroup()); setModal('group') }} onStrategies={() => {setGroupId(null);setStudentId(null);setPage('strategies')}} onAnya={() => openPage('anya')} requests={ownerRequests.items} onRequest={openRequest} onHomework={() => openPage('homework')}/>}
        {page === 'strategies'&&serverDomain.status==='ready' && !group && !student && <GroupsPage data={domainData} view={groupsView} onView={setGroupsView} filter={groupsFilter} onFilter={setGroupsFilter} onOpen={openGroup} onStudent={id=>{setStudentBackToRoster(true);openStudent(id)}} canCreate={canCreateGroups} canWrite={target=>canWriteGroup(currentUser,target)} onNew={() => { setFormError('');setDraftGroup(newGroup()); setModal('group') }} onEdit={g => {void editGroup(g)}} onStatus={(target,status)=>{void setGroupStatus(target,status).catch(()=>undefined)}} onDelete={removeGroup} onNewStudent={canCreateGroups?() => { setFormError('');setNewStudentSource('crm');setDraftStudent(newStudent('')); setModal('student') }:undefined} currentUserId={currentUser.id} isOwner={currentUser.is_owner}/>}
        {page === 'strategies'&&(serverDomain.status==='ready') && group && !student && <GroupDetailPage data={domainData} group={group} canWrite={currentGroupWritable} onBack={returnPage?returnToSource:()=>{setGroupId(null)}} backLabel={returnPage?`Вернуться: ${(visibleNav.find(item=>item.id===returnPage)?.label??extraPageLabels[returnPage])}`:'Все группы'} onStudent={id=>{setStudentBackToRoster(false);openStudent(id)}} onNewStudent={() => { setFormError('');setNewStudentSource('crm');setDraftStudent(newStudent(group.id)); setModal('student') }} onEditGroup={() => {void editGroup(group)}} onStatus={status => setGroupStatus(group,status)}/>}
        {page==='strategies'&&student&&strategyDomain.status==='loading'&&<div className="account-state" role="status"><span className="account-spinner"/>Загружаем стратегию…</div>}
        {page==='strategies'&&student&&strategyDomain.status==='error'&&<div className="account-state account-state-error" role="alert"><strong>Не удалось загрузить стратегию</strong><p>{strategyErrorMessage(strategyDomain.error)}</p><button className="btn secondary" onClick={()=>void strategyDomain.refreshStudent(student.id)}>Повторить</button></div>}
        {page === 'strategies'&&(serverDomain.status==='ready'&&strategyDomain.status==='ready') && student && <ProfilePage key={student.id} notesDrafts={notesDrafts.current} quickFillKey={quickFill.studentId===student.id?quickFill.key:0} onQuickAdd={currentStudentWritable&&student.serverBacked?quickAddTasks:undefined} data={domainData} student={student} tasks={currentTasks} initialTab={profileTab} navigationKey={profileNavigationKey} focusedHomeworkId={focusedHomeworkId} onTabChange={setProfileTab} onBack={() => {setStudentId(null);setStudentBackToRoster(false)}} onAllGroups={() => {setStudentId(null);setGroupId(null);setGroupsView('groups');setReturnPage(null);setStudentBackToRoster(false)}} onReturn={returnPage?returnToSource:studentBackToRoster?()=>{setStudentId(null);setGroupId(null);setGroupsView('students');setStudentBackToRoster(false)}:undefined} returnLabel={returnPage?(visibleNav.find(item=>item.id===returnPage)?.label??extraPageLabels[returnPage]):studentBackToRoster?'список учеников':undefined} serverManaged={student.serverBacked} hasStrategy={!student.serverBacked||Boolean(strategyDomain.strategies[student.id])} onImportStrategy={student.serverBacked&&currentStudentWritable?()=>setModal('strategyImport'):undefined} onTemplateStrategy={student.serverBacked&&currentStudentWritable?()=>setModal('strategyTemplate'):undefined} onSaveTemplate={student.serverBacked&&strategyDomain.strategies[student.id]?()=>setModal('saveTemplate'):undefined} onRestoreTask={currentStudentWritable?removeTask:undefined} onDeleteTask={currentStudentWritable?deleteTaskForever:undefined} onCreateStrategy={()=>{void strategyDomain.ensureStrategy(student.id).catch(error=>setNotice({title:'Не удалось создать стратегию',description:strategyErrorMessage(error)}))}} canEdit={currentStudentWritable} filesPanel={student.serverBacked?<StudentFilesPanel studentId={student.id} canManage={currentStudentWritable&&!student.archivedAt} onDeleted={filename=>toasts.show({title:'Файл удалён',description:filename})}/>:undefined} accountPanel={student.serverBacked?<StudentAccountPanel studentId={student.id} canManage={currentStudentWritable}/>:undefined} meetingLoading={Boolean(student.serverBacked&&learningDomain.meetingStatus==='loading')} meetingLoadError={student.serverBacked&&learningDomain.meetingErrorsByStudent.has(student.id)?learningErrorMessage(learningDomain.meetingErrorsByStudent.get(student.id)):''} homeworkLoading={Boolean(student.serverBacked&&learningDomain.homeworkStatus==='loading')} homeworkLoadError={student.serverBacked&&learningDomain.homeworkErrorsByStudent.has(student.id)?learningErrorMessage(learningDomain.homeworkErrorsByStudent.get(student.id)):''} onRetryMeetings={()=>void learningDomain.refreshMeetings(student.id).catch(()=>undefined)} onRetryHomeworks={() => void Promise.all([learningDomain.refreshHomeworks(student.id), strategyDomain.refreshStudent(student.id)]).catch(() => undefined)} onTransfer={transferGroups.length ? () => {setTransferGroupId('');setFormError('');setModal('transfer')} : undefined} onEdit={() => {void editStudent(student)}} onDelete={() => removeStudent(student)} onRestore={()=>restoreStudent(student)} onNewTask={startNewTask} onEditTask={openTask} onStudyStatus={changeStudyStatus} onMove={moveOrder} onMoveSection={moveSection} onAddSection={addSection} onRenameSection={renameSection} onDeleteSection={deleteSection} onChangeSection={changeSection} onPatch={patchStudent} onAddMeeting={addMeeting} onUpdateMeeting={updateMeeting} onDeleteMeeting={deleteMeeting} onRestoreMeeting={restoreMeeting} onCreateHomework={createHomework} onUpdateHomework={updateHomework} onDeleteHomework={deleteHomework} onRestoreHomework={restoreHomework} onHomeworkHistory={loadHomeworkHistory}/>}
        {page === 'anya' && <div className="approval-page"><div className="page-heading"><div><h1>Задачи Ани</h1><p>{anyaTab==='requests'?(currentUser.is_owner?'Задачи, которые поставили вам кураторы. Статус меняете только вы':'Поставьте Ане любую задачу: созвон, перевод ученика, вопрос — и следите за ответом'):(currentUser.is_owner?'Задачи стратегий, которые кураторы передали на проверку. Решение принимаете только вы':'Передайте задачу из стратегии — Аня проверит её и согласует или вернёт с правками')}</p></div></div>
          <div className="tabs collection-tabs anya-hub-tabs" role="tablist" aria-label="Раздел задач Ани"><button role="tab" aria-selected={anyaTab==='approvals'} className={anyaTab==='approvals'?'selected':''} onClick={()=>{anyaTabChosen.current=true;setAnyaTab('approvals')}}>Согласования <span>{anyaApprovalsPending}</span></button><button role="tab" aria-selected={anyaTab==='requests'} className={anyaTab==='requests'?'selected':''} onClick={()=>{anyaTabChosen.current=true;setAnyaTab('requests')}}>Задачи <span>{anyaRequestsPending}</span></button></div>
          {anyaTab==='requests'?<OwnerRequestsPanel createKey={requestCreateKey} onCreateOpened={()=>setRequestCreateKey(0)} focusId={focusRequestId} onFocused={() => setFocusRequestId(null)} data={domainData} requests={ownerRequests} currentUserId={currentUser.id} isOwner={currentUser.is_owner} onStudent={id=>openStudent(id)}/>:<AnyaPage embedded data={domainData} reviewer={currentUser.is_owner} loading={serverDomain.status==='loading'||strategyDomain.status==='loading'} error={serverDomain.status==='error'?groupStudentErrorMessage(serverDomain.error):strategyDomain.status==='error'?strategyErrorMessage(strategyDomain.error):''} partialErrorCount={serverDomain.partialErrorCount+strategyDomain.partialErrorCount} onRetry={()=>{void serverDomain.load();void strategyDomain.load()}} onStudent={id=>openStudent(id,'strategy')} onTask={openTask} onApproval={setApproval} canWriteTask={task=>{const target=domainData.students.find(item=>item.id===task.studentId);return Boolean(target&&canWriteStudent(currentUser,target,domainData.groups))}}/>}</div>}
        {page === 'homework' && <HomeworkPage data={domainData} serverManaged loading={serverDomain.status==='loading'||strategyDomain.status==='loading'||learningDomain.homeworkStatus==='loading'} error={serverDomain.status==='error'?groupStudentErrorMessage(serverDomain.error):strategyDomain.status==='error'?strategyErrorMessage(strategyDomain.error):learningDomain.homeworkStatus==='error'?learningErrorMessage(learningDomain.homeworkError):''} partialErrorCount={serverDomain.partialErrorCount+strategyDomain.partialErrorCount+learningDomain.homeworkPartialErrorCount} onRetry={()=>{void serverDomain.load();void strategyDomain.load();void learningDomain.loadHomeworks()}} onStudent={(id,homeworkId)=>openStudent(id,'homework',homeworkId)} onTask={openTask} onUpdate={updateHomework} onDelete={deleteHomework} onRestore={restoreHomework} onHistory={loadHomeworkHistory} canWriteHomework={homework=>{const target=domainData.students.find(item=>item.id===homework.studentId);return Boolean(target&&canWriteStudent(currentUser,target,domainData.groups))}}/>}
        {page === 'prompts' && <Suspense fallback={<div className="knowledge-loading">Загружаем библиотеку…</div>}><KnowledgePage kind="prompts"/></Suspense>}
        {page === 'profile' && <MyAccountPage user={currentUser} groupCount={domainData.groups.filter(item=>item.curatorId===currentUser.id&&item.status!=='archived').length} onSaved={refreshCurrentUser} onChangePassword={() => setModal('password')} onLogout={() => { setLogoutPending(true); void signOut().finally(() => setLogoutPending(false)) }}/>}
        {page === 'accounts' && <AccountAdminPage currentUser={currentUser} onRefreshUser={refreshCurrentUser}/>}
        {page === 'migration' && <Suspense fallback={<div className="account-state" role="status"><span className="account-spinner"/>Загружаем перенос данных…</div>}><MigrationPage currentUser={currentUser} onCutover={completeCutover}/></Suspense>}
      </div></div>
    </main>
    {student&&student.serverBacked&&<StrategyTemplateDialog open={modal==='strategyTemplate'} student={student} students={domainData.students} groupName={item=>domainData.groups.find(group=>group.id===item.groupId)?.name||'Без группы'} currentUserId={currentUser.id} isOwner={currentUser.is_owner} onClose={()=>setModal(null)} onApplied={async()=>{setModal(null);await Promise.allSettled([serverDomain.refreshStudent(student.id),strategyDomain.refreshStudent(student.id)]);setProfileTab('strategy')}}/>}
    {student&&student.serverBacked&&strategyDomain.strategies[student.id]&&<SaveTemplateDialog open={modal==='saveTemplate'} strategyId={strategyDomain.strategies[student.id]!.id} defaultName={student.desiredPosition||`Стратегия · ${student.name}`} onClose={()=>setModal(null)} onSaved={template=>{setModal(null);toasts.show({title:'Шаблон сохранён',description:`«${template.name}» доступен всем кураторам в «Из шаблона»`})}}/>}
    {student&&student.serverBacked&&<StrategyImportDialog open={modal==='strategyImport'} student={student} onClose={()=>setModal(null)} onImported={async()=>{await Promise.allSettled([serverDomain.refreshStudent(student.id),strategyDomain.refreshStudent(student.id)]);setProfileTab('strategy')}}/>}
    <Dialog open={modal === 'password'} title="Сменить пароль" description="На других устройствах потребуется войти заново" onClose={() => setModal(null)}>
      {modal==='password'&&<ChangePasswordForm onSubmit={async payload => { await changePassword(payload); setModal(null); toasts.show({title:'Пароль изменён',description:'Вы остаётесь в системе. На других устройствах потребуется войти с новым паролем'}) }}/>}
    </Dialog>
    <Dialog open={modal === 'transfer' && Boolean(student)} title={student?.groupId?'Перевести в другую группу':'Распределить в группу'} onClose={() => setModal(null)} dismissible={!formPending}>
      <form className="backup-content" onSubmit={event => {event.preventDefault();void transferStudent()}}>
        <p>Стратегия, аккаунт и учебная история ученика сохранятся</p>
        <Select aria-label="Группа назначения" value={transferGroupId} disabled={formPending} onChange={event => setTransferGroupId(event.target.value)}>
          <option value="">Выберите группу</option>
          {transferGroups.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
        {formError&&<p role="alert">{formError}</p>}
        <button className="btn primary" type="submit" disabled={formPending || !transferGroups.some(item => item.id === transferGroupId)}>{formPending ? 'Сохраняем…' : student?.groupId ? 'Перевести' : 'Распределить'}</button>
        <button className="btn secondary" type="button" disabled={formPending} onClick={() => setModal(null)}>Отмена</button>
      </form>
    </Dialog>
    <Dialog open={modal === 'group'&&Boolean(draftGroup)} title={draftGroup&&(draftGroup.serverBacked) ? 'Редактировать группу' : 'Новая группа'} onClose={() => {if(!formPending)setModal(null)}} dismissible={!formPending}>{draftGroup&&<GroupForm draft={draftGroup} setDraft={setDraftGroup} onSave={()=>{void saveGroup()}} onCancel={() => setModal(null)} pending={formPending} error={formError}/>}</Dialog>
    <Dialog open={modal === 'student'&&Boolean(draftStudent)} title={draftStudent&&(draftStudent.serverBacked) ? 'Профиль ученика' : 'Новый ученик'} onClose={() => {if(!formPending)setModal(null)}} dismissible={!formPending} wide>{draftStudent&&<StudentForm draft={draftStudent} setDraft={setDraftStudent} groups={draftStudent.serverBacked?domainData.groups:assignableGroups} onSave={()=>{void saveStudent()}} onCancel={() => setModal(null)} pending={formPending} error={formError} groupLocked={Boolean(draftStudent.serverBacked)} strategySource={draftStudent.serverBacked?undefined:newStudentSource} onStrategySource={setNewStudentSource}/>}</Dialog>
    <Dialog open={modal === 'taskDetail'&&Boolean(focusedTask)} title={focusedTask&&hasTechnicalUntitledTitle(focusedTask)?'Задача':focusedTask?.title||'Задача'} onClose={() => setModal(null)} wide>{focusedTask&&<TaskDetail task={focusedTask} studentName={focusedStudent?.name||''} groupName={focusedGroup?.name||''} sectionTitle={domainData.sections.find(section=>section.id===focusedTask.sectionId)?.title} onStatus={status=>changeStudyStatus(focusedTask.id,status)} onHandoff={comment=>strategyDomain.createApproval(focusedTask,comment).then(()=>undefined).catch(error=>setNotice({title:'Не удалось передать задачу Ане',description:strategyErrorMessage(error)}))} homeworkTitle={focusedHomework?.title} onHomework={focusedHomework?()=>{setModal(null);setFocusedHomeworkId(focusedHomework.id);setProfileTab('homework');setProfileNavigationKey(key=>key+1)}:undefined} onEdit={()=>{setFormError('');setDraftTask({...focusedTask});setModal('task')}} canEdit={focusedTaskWritable}/>}</Dialog>
    <Dialog open={modal === 'task'&&Boolean(draftTask)} title={draftTask&&(draftTask.serverBacked)?'Редактировать задачу':'Новая задача'} onClose={()=>{if(!formPending)setModal(null)}} dismissible={!formPending} wide>{draftTask&&<TaskForm draft={draftTask} setDraft={setDraftTask} sections={domainData.sections.filter(section=>section.studentId===draftTask.studentId)} existing={Boolean(draftTask.serverBacked)} serverManaged={Boolean(draftTask.serverBacked||domainData.students.some(item=>item.id===draftTask.studentId))} pending={formPending} error={formError} onSave={()=>{void saveTask()}} onCancel={()=>setModal(null)} onDelete={()=>removeTask(draftTask)}/>}</Dialog>
    {confirmState?.danger?<DeleteConfirmDialog open title={confirmState.title} description={confirmState.description} confirmLabel={confirmState.confirmLabel} getErrorMessage={confirmState.getErrorMessage} onConfirm={confirmState.action} onClose={()=>setConfirmState(null)}/>:<ConfirmDialog open={Boolean(confirmState)} title={confirmState?.title||''} description={confirmState?.description||''} confirmLabel={confirmState?.confirmLabel} getErrorMessage={confirmState?.getErrorMessage} onConfirm={confirmState?.action||(()=>{})} onClose={()=>setConfirmState(null)}/>}
    <ToastRegion toasts={toasts.toasts} onDismiss={toasts.dismiss} onShow={toasts.show}/>
    <NoticeDialog open={Boolean(notice)} title={notice?.title||''} description={notice?.description||''} onClose={()=>setNotice(null)}/>
  </div>
}

export default App
