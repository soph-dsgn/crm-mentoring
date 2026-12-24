import { useEffect, useState } from 'react'
import type { CuratorSummary, FocusOfDay as Focus, TeamOffers, WeeklySummary } from './api/contracts'
import { studentsApi } from './api/students'
import { usersApi } from './api/users'
import FocusOfDay from './FocusOfDay'
import { allowOnce, confetti } from './delight'
import { PlusIcon as Plus } from '@phosphor-icons/react'
import type { OwnerRequestRead } from './api/ownerRequests'
import { activeTasks, APPROVAL_STATUS, approvalState, dateLabel, groupProgress, needsAnyaApproval } from './data'
import type { AppData, Group, StrategyTask, Student } from './types'

type Attention = { student: Student; blockers: number; stale: boolean }
type Props = {
  data: AppData; activeGroups: Group[]; tasks: StrategyTask[]; attention: Attention[]; upcoming: StrategyTask[]
  onGroup: (id: string) => void; onStudent: (id: string) => void; onTask: (id: string) => void; onReview: (id: string) => void
  onNewGroup: () => void; onStrategies: () => void; onAnya: () => void; onHomework: () => void; requests?: OwnerRequestRead[]; onRequest?: (id: string) => void; canLaunch?: (group: Group) => boolean
  /** «Мой день»: who is looking, so the owner can switch between own students and everyone. */
  userName?: string; currentUserId?: string; isOwner?: boolean; now?: Date; showGreeting?: boolean; showWeeklySummary?: boolean; focus?: Focus | null; onFocus?: (taskIds: string[]) => Promise<void>
}
type Row = { id: string; title: string; detail: string; actionLabel: string; action: () => void }

// Curators do not set deadlines: work is tracked by how long it has been moving, not by due dates.
const STALE_DAYS = 14
const DAY_MS = 86_400_000

function Panel({ title, subtitle, rows, action, limit = 4, className = '' }: { title: string; subtitle: string; rows: Row[]; action?: { label: string; run: () => void }; limit?: number; className?: string }) {
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? rows : rows.slice(0, limit)
  return <section className={`overview-panel ${className}`.trim()}><div className="overview-panel-head"><div><h2>{title}</h2><p>{subtitle}</p></div>{action && <button onClick={action.run}>{action.label}</button>}</div>
    <div className="overview-list">{visible.map(row => <button key={row.id} onClick={row.action}><span><strong>{row.title}</strong><small>{row.detail}</small></span><span className="overview-row-action">{row.actionLabel}</span></button>)}</div>
    {rows.length > limit && <button className="overview-expand" onClick={() => setExpanded(!expanded)}>{expanded ? 'Свернуть' : `Показать все · ${rows.length}`}</button>}
  </section>
}

const pluralWord = (count: number, one: string, few: string, many: string) => count % 10 === 1 && count % 100 !== 11 ? one : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? few : many
const WEEKLY_KEY = 'crm.weekly-summary.hidden'
const localDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const plural = (count: number, one: string, few: string, many: string) => `${count} ${pluralWord(count, one, few, many)}`
const studentCount = (count: number) => plural(count, 'ученик', 'ученика', 'учеников')
const daysSince = (value: string, now: Date) => { const at = Date.parse(value); return Number.isNaN(at) ? 0 : Math.max(0, Math.floor((now.getTime() - at) / DAY_MS)) }
const daysLabel = (days: number) => days === 0 ? 'сегодня' : plural(days, 'день', 'дня', 'дней')

function greeting(now: Date): string {
  const hour = now.getHours()
  return hour >= 5 && hour < 12 ? 'Доброе утро' : hour >= 12 && hour < 18 ? 'Добрый день' : hour >= 18 ? 'Добрый вечер' : 'Доброй ночи'
}

export default function PlanOverview({ data, activeGroups, attention, onGroup, onStudent, onTask, onReview, onNewGroup, onStrategies, onAnya, onHomework, requests = [], onRequest, canLaunch, userName = '', currentUserId = '', isOwner = false, now = new Date(), showGreeting = true, showWeeklySummary = true, focus = null, onFocus }: Props) {
  const [scope, setScope] = useState<'mine' | 'all'>('all')
  const [teamOffers, setTeamOffers] = useState<TeamOffers | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    studentsApi.teamOffers(controller.signal).then(setTeamOffers).catch(() => undefined)
    return () => controller.abort()
  }, [])
  // «Итоги недели» come on Monday and stay until hidden; one request a visit, nothing on other days.
  const monday = now.getDay() === 1
  const [week, setWeek] = useState<WeeklySummary | null>(null)
  useEffect(() => {
    if (!showWeeklySummary || !monday) return
    const controller = new AbortController()
    studentsApi.weeklySummary(controller.signal).then(summary => { if (localStorage.getItem(WEEKLY_KEY) !== summary.week_start) setWeek(summary) }).catch(() => undefined)
    return () => controller.abort()
  }, [showWeeklySummary, monday])
  // Curator birthdays: month and day only; a banner on the day itself.
  const [curators, setCurators] = useState<CuratorSummary[]>([])
  useEffect(() => {
    const controller = new AbortController()
    usersApi.listCurators(controller.signal).then(setCurators).catch(() => undefined)
    return () => controller.abort()
  }, [])
  const todayKey = localDay(now)
  const birthdayPeople = curators.filter(person => person.is_active && person.birthday === todayKey.slice(5))
  const ownBirthday = birthdayPeople.some(person => person.id === currentUserId)
  const colleagues = birthdayPeople.filter(person => person.id !== currentUserId).map(person => person.display_name || person.login)
  useEffect(() => { if (ownBirthday && allowOnce(`birthday-${todayKey}`, DAY_MS)) confetti() }, [ownBirthday, todayKey])
  const pinned = focus?.day === todayKey ? focus.task_ids : []
  const hideWeek = () => { if (week) localStorage.setItem(WEEKLY_KEY, week.week_start); setWeek(null) }
  const weekParts = week ? [week.tasks_done && plural(week.tasks_done, 'задача выполнена', 'задачи выполнены', 'задач выполнено'), week.homeworks_accepted && plural(week.homeworks_accepted, 'ДЗ принято', 'ДЗ принято', 'ДЗ принято'), week.stages_passed && plural(week.stages_passed, 'этап пройден', 'этапа пройдено', 'этапов пройдено'), week.offers && `${plural(week.offers, 'оффер', 'оффера', 'офферов')} 🎉`].filter(Boolean) : []
  const groups = isOwner && scope === 'mine' ? activeGroups.filter(group => group.curatorId === currentUserId) : activeGroups
  const studentIds = new Set(data.students.filter(s => !s.archivedAt && groups.some(g => g.id === s.groupId)).map(s => s.id))
  const tasks = activeTasks(data.tasks).filter(task => studentIds.has(task.studentId))
  const person = (id: string) => data.students.find(s => s.id === id)?.name || 'Ученик удалён'

  const reviews = data.homeworks.filter(h => !h.deletedAt && h.status === 'submitted' && studentIds.has(h.studentId)).sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
  // Anya decides on handed-over tasks; a curator acts on returned ones and waits on the rest.
  const anyaRows = tasks.filter(needsAnyaApproval).filter(task => isOwner ? ['sent', 'reviewing'].includes(approvalState(task)) : ['revision', 'to_send'].includes(approvalState(task)))
    .sort((a, b) => Number(approvalState(b) === 'revision') - Number(approvalState(a) === 'revision'))
  const moving = tasks.filter(task => task.studyStatus === 'in_progress' && task.reviewStatus !== 'pending')
    .map(task => ({ task, days: daysSince(task.updatedAt, now) }))
  const inProgress = moving.filter(item => item.days < STALE_DAYS).sort((a, b) => b.days - a.days)
  const quiet = [...moving.filter(item => item.days >= STALE_DAYS), ...tasks.filter(task => task.studyStatus === 'hold').map(task => ({ task, days: daysSince(task.updatedAt, now) })).filter(item => item.days >= STALE_DAYS)]
    .sort((a, b) => b.days - a.days)
  const paused = tasks.filter(task => task.studyStatus === 'hold').map(task => ({ task, days: daysSince(task.updatedAt, now) })).filter(item => item.days < STALE_DAYS)
  const needsCare = attention.filter(item => studentIds.has(item.student.id))
  const recentOffers = data.students.filter(student => student.offerOn && daysSince(student.offerOn, now) <= 30).sort((a, b) => (b.offerOn ?? '').localeCompare(a.offerOn ?? ''))

  // Curators set tasks for Anya: a new one waits for her answer, one in progress comes back on its due day.
  const requestRows = isOwner ? requests.filter(item => item.status === 'new' || (item.status === 'in_progress' && item.due_date !== null && item.due_date <= todayKey))
    .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.created_at.localeCompare(b.created_at)) : []
  const overdue = (item: OwnerRequestRead) => item.due_date !== null && item.due_date < todayKey

  const name = userName.trim().split(/\s+/)[0]
  const summary = [reviews.length && plural(reviews.length, 'работа ждёт', 'работы ждут', 'работ ждут') + ' проверки', requestRows.length && plural(requestRows.length, 'задача от кураторов', 'задачи от кураторов', 'задач от кураторов'), anyaRows.length && (isOwner ? `${anyaRows.length} на согласовании` : `${anyaRows.length} по согласованиям`), quiet.length && `${quiet.length} давно без движения`].filter(Boolean).join(' · ')

  return <div className="workspace-board overview-workspace">
    <div className="board-heading overview-day-heading">
      <div><h1>Мой день</h1><p className="overview-greeting">{showGreeting && `${greeting(now)}${name ? `, ${name}` : ''}! `}{summary || (now.getDay() === 5 && now.getHours() >= 17 ? 'Срочного нет — хороших выходных! 🌿' : 'Срочного нет — можно спокойно двигать стратегии')}</p></div>
      {isOwner && <div className="tabs overview-scope" role="tablist" aria-label="Чьи ученики"><button role="tab" aria-selected={scope === 'all'} className={scope === 'all' ? 'selected' : ''} onClick={() => setScope('all')}>Все кураторы</button><button role="tab" aria-selected={scope === 'mine'} className={scope === 'mine' ? 'selected' : ''} onClick={() => setScope('mine')}>Мои ученики</button></div>}
    </div>
    {week && <section className="weekly-summary" aria-label="Итоги недели"><div><strong>Итоги прошлой недели</strong><p>{weekParts.length ? weekParts.join(' · ') : 'Неделя была спокойной — новая начинается с чистого листа'}</p></div><button type="button" className="btn secondary" onClick={hideWeek}>Скрыть</button></section>}
    {(ownBirthday || colleagues.length > 0) && <p className="birthday-banner" role="status">🎂 {ownBirthday ? `С днём рождения${name ? `, ${name}` : ''}! Пусть сегодня всё получается легко${colleagues.length ? '. ' : ''}` : ''}{colleagues.length ? `Сегодня день рождения у ${colleagues.join(', ')} — можно поздравить` : ''}</p>}
    <div className="overview-status-strip" aria-label="Сводка дня">
      <button onClick={onHomework}><strong key={reviews.length} className="count-roll">{reviews.length}</strong><span>ждут проверки</span></button>
      <div><strong key={inProgress.length} className="count-roll">{inProgress.length}</strong><span>в работе</span></div>
      <div><strong>{quiet.length + needsCare.length}</strong><span>давно без движения</span></div>
      {teamOffers && teamOffers.total > 0 && <div className="overview-offers"><strong>{teamOffers.total}</strong><span>{pluralWord(teamOffers.total, 'оффер', 'оффера', 'офферов')} у команды{teamOffers.last_30_days ? ` · +${teamOffers.last_30_days} за месяц` : ''}</span></div>}
      <button onClick={onAnya}><strong key={anyaRows.length} className="count-roll">{anyaRows.length}</strong><span>{isOwner ? 'ждут вашего решения' : 'по согласованиям'}</span></button>
    </div>
    <div className="overview-grid">
      {onFocus && <FocusOfDay tasks={tasks} pinned={pinned} person={person} onTask={onTask} onSave={onFocus}/>}
      {reviews.length > 0 && <Panel title={`Ждёт проверки · ${reviews.length}`} subtitle="Сначала те, что ждут дольше" rows={reviews.map(h => ({ id: h.id, title: h.title, detail: `${person(h.studentId)} · сдано ${dateLabel(h.submittedAt.slice(0, 10))}`, actionLabel: 'Проверить', action: () => onReview(h.id) }))} action={{ label: 'Вся очередь', run: onHomework }}/>}
      {anyaRows.length > 0 && <Panel title={isOwner ? `Ждут вашего решения · ${anyaRows.length}` : `Согласования · ${anyaRows.length}`} subtitle={isOwner ? 'Задачи, которые кураторы передали на проверку' : 'Сначала вернувшиеся с правками'} rows={anyaRows.map(t => ({ id: t.id, title: t.title, detail: `${person(t.studentId)} · ${APPROVAL_STATUS[approvalState(t)]}`, actionLabel: 'Открыть', action: () => onTask(t.id) }))} action={{ label: 'Задачи Ани', run: onAnya }}/>}
      {requestRows.length > 0 && <Panel title={`Задачи от кураторов · ${requestRows.length}`} subtitle="Новые и те, у которых подошёл срок" rows={requestRows.map(item => ({ id: item.id, title: item.title, detail: [item.author_name, item.due_date && `${overdue(item) ? 'просрочено' : 'срок'} ${dateLabel(item.due_date)}`].filter(Boolean).join(' · '), actionLabel: 'Открыть', action: () => onRequest?.(item.id) }))}/>}
      {inProgress.length > 0 && <Panel className="overview-panel-upcoming" title={`В работе · ${inProgress.length}`} subtitle="Ученики двигаются в своём темпе" rows={inProgress.map(({ task, days }) => ({ id: task.id, title: task.title, detail: `${person(task.studentId)} · в работе ${daysLabel(days)}`, actionLabel: 'Открыть', action: () => onTask(task.id) }))}/>}
      {(quiet.length > 0 || needsCare.length > 0) && <Panel title={`Давно без движения · ${quiet.length + needsCare.length}`} subtitle="Можно мягко напомнить или спросить, чем помочь" rows={[
        ...needsCare.map(item => ({ id: `student-${item.student.id}`, title: item.student.name, detail: [item.blockers && `${item.blockers} ${item.blockers === 1 ? 'задача заблокирована' : 'задачи заблокированы'}`, item.stale && 'стратегия давно не менялась'].filter(Boolean).join(' · '), actionLabel: 'Профиль', action: () => onStudent(item.student.id) })),
        ...quiet.map(({ task, days }) => ({ id: task.id, title: task.title, detail: `${person(task.studentId)} · без изменений ${daysLabel(days)}`, actionLabel: 'Открыть', action: () => onTask(task.id) })),
      ]}/>}
      {recentOffers.length > 0 && <Panel className="overview-panel-offers" title={`Офферы за месяц · ${recentOffers.length} 🎉`} subtitle="Главный результат менторства — можно поздравить" rows={recentOffers.map(student => ({ id: `offer-${student.id}`, title: student.name, detail: `оффер ${dateLabel(student.offerOn ?? '')}`, actionLabel: 'Профиль', action: () => onStudent(student.id) }))}/>}
      {paused.length > 0 && <Panel title={`На паузе · ${paused.length}`} subtitle="Отложено, но не забыто" rows={paused.map(({ task }) => ({ id: task.id, title: task.title, detail: person(task.studentId), actionLabel: 'Открыть', action: () => onTask(task.id) }))}/>}
      {groups.length > 0 && <Panel className="overview-panel-groups" title={`Активные группы · ${groups.length}`} subtitle="Группы и ученики текущего обучения" rows={groups.map(g => ({ id: g.id, title: g.name, detail: `${studentCount(data.students.filter(s => !s.archivedAt && s.groupId === g.id).length)} · ${groupProgress(data, g)}% плана${isOwner && g.curatorName ? ` · ${g.curatorId === currentUserId ? 'вы' : g.curatorName}` : ''}`, actionLabel: 'Открыть группу', action: () => onGroup(g.id) }))} action={{ label: 'Все группы', run: onStrategies }} limit={6}/>}
    </div>
    {activeGroups.length === 0 && (() => { const backlog = data.groups.filter(group => group.status === 'backlog' && (canLaunch ? canLaunch(group) : true)); return <div className="overview-start"><p>{backlog.length ? `Активных групп пока нет. В бэклоге: ${backlog.map(group => group.name).join(', ')} — запустите группу, чтобы она появилась в очереди` : 'Активных групп пока нет'}</p>{backlog.length === 1 ? <button className="btn dark" onClick={() => onGroup(backlog[0].id)}>Открыть группу</button> : backlog.length > 1 ? <button className="btn dark" onClick={onStrategies}>Все группы</button> : <button className="btn dark" onClick={onNewGroup}><Plus size={17}/> Создать группу</button>}</div> })()}
  </div>
}
