import { useState, type MouseEvent } from 'react'
import { motion } from 'framer-motion'
import { ArchiveIcon as Archive, ArrowLeftIcon as ArrowLeft, CheckCircleIcon as CheckCircle, DotsThreeIcon as More, PencilSimpleIcon as Pencil, PlayIcon as Play, PlusIcon as Plus, ArrowCounterClockwiseIcon as RotateCcw, MagnifyingGlassIcon as Search, UsersIcon as Users } from '@phosphor-icons/react'
import Select from './Select'
import Avatar from './Avatar'
import { dateLabel, daysUntil, GROUP_STATUS, groupNextTask, groupProgress, nearestTask, positionsLabel, progress, STAGES, studentTasks, stageLabel } from './data'
import type { AppData, Group, GroupStatus, Stage, Student } from './types'
import { useCalmMotion } from './motion'
import GroupGraduation from './GroupGraduation'
import { confetti } from './delight'
import { ConfirmDialog } from './Dialogs'

const order:GroupStatus[] = ['active','backlog','completed','archived']
const plural = (n:number, one:string, few:string, many:string) => `${n} ${n%10===1&&n%100!==11?one:n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?few:many}`
const fullDate = (date:string) => date?new Date(`${date}T00:00:00`).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}):'Дата не указана'
const countdown = (group:Group) => { const days=daysUntil(group.status==='backlog'?group.startsAt:group.endsAt); if(days===null)return 'Дата не указана'; if(group.status==='backlog')return days<0?'Плановый старт прошёл — ожидает запуска':days===0?'Плановый старт сегодня':`До старта ${plural(days,'день','дня','дней')}`; if(group.status==='active')return days<0?'Плановый срок завершения прошёл':days===0?'Плановое завершение сегодня':`До завершения ${plural(days,'день','дня','дней')}`; return group.actualEndsAt?`Завершена ${dateLabel(group.actualEndsAt)}`:'Обучение завершено' }

const CompleteGroupDialog=({group,onConfirm,onClose}:{group:Group|null;onConfirm:(group:Group)=>void|Promise<void>;onClose:()=>void})=><ConfirmDialog open={Boolean(group)} title="Завершить группу?" description={`Группа «${group?.name||''}» перейдёт в «Завершённые» с сегодняшней датой. Стратегии и профили учеников не изменятся`} confirmLabel="Завершить группу" onConfirm={()=>group?onConfirm(group):undefined} onClose={onClose}/>

export function GroupsPage({data,view,onView,filter,onFilter,onOpen,onStudent,onNew,onNewStudent,onEdit,onStatus,onDelete,canCreate=true,canWrite=()=>true,currentUserId='',isOwner=false}:{data:AppData;view:'groups'|'students';onView:(view:'groups'|'students')=>void;filter:GroupStatus;onFilter:(status:GroupStatus)=>void;onOpen:(id:string)=>void;onStudent:(id:string)=>void;onNew:()=>void;onNewStudent?:()=>void;onEdit:(g:Group)=>void;onStatus:(g:Group,s:GroupStatus)=>void;onDelete:(g:Group)=>void;canCreate?:boolean;canWrite?:(g:Group)=>boolean;currentUserId?:string;isOwner?:boolean}) {
  const calm=useCalmMotion()
  const [curator,setCurator]=useState('all')
  const [studentGroup,setStudentGroup]=useState('all')
  const [completing,setCompleting]=useState<Group|null>(null)
  const [studentStage,setStudentStage]=useState<Stage|'all'>('all')
  const [showArchived,setShowArchived]=useState(false)
  const [search,setSearch]=useState('')
  // The owner sees every group; curators are taken from the groups themselves.
  const curators=[...new Map(data.groups.filter(g=>g.curatorId&&g.curatorId!==currentUserId).map(g=>[g.curatorId as string,g.curatorName||'Куратор'])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'ru'))
  const byCurator=(group:Group)=>curator==='all'||(curator==='mine'?group.curatorId===currentUserId:group.curatorId===curator)
  const visibleGroups=data.groups.filter(byCurator)
  const groups=visibleGroups.filter(g=>g.status===filter).sort((a,b)=>filter==='backlog'?a.startsAt.localeCompare(b.startsAt):b.startsAt.localeCompare(a.startsAt))
  const card=(g:Group)=><div key={g.id}><GroupCard data={data} group={g} canWrite={canWrite(g)} mine={g.curatorId===currentUserId} onOpen={()=>onOpen(g.id)} onEdit={()=>onEdit(g)} onStatus={s=>s==='completed'&&g.status==='active'?setCompleting(g):onStatus(g,s)} onDelete={()=>onDelete(g)}/></div>
  // The owner sees every group, one section per curator: own groups first, then curators by name.
  const curatorSections=[...new Set(groups.map(g=>g.curatorId||''))].map(id=>({id,mine:id===currentUserId,name:groups.find(g=>g.curatorId===id)?.curatorName||'Куратор не назначен',groups:groups.filter(g=>(g.curatorId||'')===id)})).sort((a,b)=>Number(b.mine)-Number(a.mine)||a.name.localeCompare(b.name,'ru'))
  const query=search.trim().toLocaleLowerCase('ru-RU')
  const activeStudents=data.students.filter(s=>!s.archivedAt)
  const unassignedCount=activeStudents.filter(s=>!s.groupId).length
  const students=data.students.filter(s=>(showArchived||!s.archivedAt)&&(studentGroup==='all'||(studentGroup==='none'?!s.groupId:s.groupId===studentGroup))&&(studentStage==='all'||(s.stageKnown!==false&&s.stage===studentStage))&&s.name.toLocaleLowerCase('ru-RU').includes(query))
  // Students without a group come first: they still need a decision. Then groups by status and name.
  const groupOf=(id:string)=>data.groups.find(g=>g.id===id)
  const rank=(id:string)=>{const group=groupOf(id);return group?order.indexOf(group.status):-1}
  const sections=[...new Set(students.map(s=>s.groupId))].sort((a,b)=>rank(a)-rank(b)||(groupOf(a)?.name||'').localeCompare(groupOf(b)?.name||'','ru')).map(groupId=>({groupId,group:groupOf(groupId),members:students.filter(s=>s.groupId===groupId).sort((a,b)=>a.name.localeCompare(b.name,'ru'))}))
  const action=view==='groups'?(canCreate&&<button className="btn dark" onClick={onNew}><Plus size={18}/> Новая группа</button>):(onNewStudent&&<button className="btn dark" onClick={onNewStudent}><Plus size={18}/> Новый ученик</button>)
  return <><CompleteGroupDialog group={completing} onConfirm={g=>onStatus(g,'completed')} onClose={()=>setCompleting(null)}/><div className="page-heading editorial-page-head"><div><h1>Группы и ученики</h1></div>{action}</div>
    <div className="groups-toolbar"><div className="tabs collection-tabs" role="tablist" aria-label="Что показать"><button role="tab" aria-selected={view==='groups'} className={view==='groups'?'selected':''} onClick={()=>onView('groups')}>Группы <span>{visibleGroups.length}</span></button><button role="tab" aria-selected={view==='students'} className={view==='students'?'selected':''} onClick={()=>onView('students')}>Ученики <span>{activeStudents.length}</span></button></div>
    {view==='groups'&&isOwner&&<Select aria-label="Фильтр по куратору" value={curator} onChange={event=>setCurator(event.target.value)}><option value="all">Все кураторы</option><option value="mine">Мои группы</option>{curators.map(([id,name])=><option key={id} value={id}>{name}</option>)}</Select>}</div>
    {view==='groups'&&<><div className="tabs lifecycle-tabs">{order.map(status=><button key={status} className={filter===status?'selected':''} onClick={()=>onFilter(status)}>{status==='active'?'Активные':status==='backlog'?'Бэклог':status==='completed'?'Завершённые':'Архив'} <span>{visibleGroups.filter(g=>g.status===status).length}</span>{filter===status&&<motion.i className="motion-tab-indicator" layoutId="groups-tab-indicator" transition={calm.tab}/>}</button>)}</div>
    {groups.length?(isOwner&&curator==='all'?<div className="curator-sections">{curatorSections.map(section=><section className="curator-section" key={section.id} aria-label={`Куратор: ${section.name}`}><h3>{section.mine?'Мои группы':section.name}<span>{section.groups.length}</span></h3><div className="editorial-group-list">{section.groups.map(card)}</div></section>)}</div>:<div className="editorial-group-list">{groups.map(card)}</div>):<div className="profile-empty"><Users size={28}/><strong>{filter==='backlog'?'Пока нет запланированных групп':filter==='archived'?'Архив пуст':filter==='completed'?'Завершённых групп пока нет':'Нет активных групп'}</strong><p>{filter==='active'?'Проверьте бэклог или создайте новую группу':'Группы этого статуса появятся здесь'}</p></div>}
    </>}
    {view==='students'&&<><div className="roster-head"><div><h2>Ученики <span>{students.length}</span></h2>{unassignedCount>0&&<button className="roster-unassigned" onClick={()=>setStudentGroup('none')}>Без группы: {unassignedCount}</button>}</div><div className="roster-filters"><label className="roster-search"><Search size={15}/><input aria-label="Поиск ученика" placeholder="Поиск по имени" value={search} onChange={e=>setSearch(e.target.value)}/></label><Select aria-label="Фильтр группы" value={studentGroup} onChange={e=>setStudentGroup(e.target.value)}><option value="all">Все группы</option><option value="none">Без группы</option>{data.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</Select><Select aria-label="Фильтр этапа" value={studentStage} onChange={e=>setStudentStage(e.target.value as Stage|'all')}><option value="all">Все этапы</option>{STAGES.map(s=><option key={s.id} value={s.id}>{s.number}. {s.label}</option>)}</Select><label className="check-row roster-archived"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Архивные</label></div></div>
    {sections.length?<div className="roster-sections">{sections.map(({groupId,group,members})=><section className="roster-section" key={groupId||'none'} aria-label={group?group.name:'Без группы'}><h3>{group?group.name:'Без группы'} <span>{members.length}</span><small>{group?`${GROUP_STATUS[group.status]}${group.curatorName?` · куратор ${group.curatorId===currentUserId?'вы':group.curatorName}`:''}`:'Распределите в группу из профиля ученика'}</small></h3><div className="roster-list">{members.map(s=>{const tasks=studentTasks(data,s.id);const next=nearestTask(tasks,data.sections);return <button className="roster-row" key={s.id} onClick={()=>onStudent(s.id)}><Avatar student={s} size="sm"/><span className="roster-name"><strong>{s.name}</strong><small>{s.archivedAt?'Профиль в архиве':s.stageKnown===false?'Этап не указан':stageLabel(s.stage)}{positionsLabel(s)?` · ${positionsLabel(s)}`:''}</small></span><span className="roster-next">{next?next.title:'Нет ближайшей задачи'}</span><strong className="roster-progress">{tasks.length?`${progress(tasks)}%`:'—'}</strong><span className="roster-open">Открыть профиль</span></button>})}</div></section>)}</div>:<div className="profile-empty"><strong>{data.students.length?'Ученики не найдены':'Учеников пока нет'}</strong><p>{data.students.length?'Измените фильтры':'Создайте ученика — распределить в группу можно позже'}</p></div>}</>}
  </>
}

function GroupCard({data,group,onOpen,onEdit,onStatus,onDelete,canWrite,mine=false}:{data:AppData;group:Group;onOpen:()=>void;onEdit:()=>void;onStatus:(s:GroupStatus)=>void;onDelete:()=>void;canWrite:boolean;mine?:boolean}) {
  const students=data.students.filter(s=>s.groupId===group.id)
  const studentIds=new Set(students.map(student=>student.id))
  const hasTasks=data.tasks.some(task=>studentIds.has(task.studentId))
  const next=groupNextTask(data,group)
  const value=groupProgress(data,group)
  const serverManaged=Boolean(group.serverBacked)
  const run=(action:()=>void)=>(event:MouseEvent<HTMLButtonElement>)=>{action();event.currentTarget.closest('details')?.removeAttribute('open')}
  return <article className="editorial-group-row">
    <div className="editorial-group-card-head"><div><span className="group-status-text">{GROUP_STATUS[group.status]}{!canWrite?' · только просмотр':''}</span><h2>{group.name}</h2>{group.curatorName&&<span className="group-curator">Куратор: {mine?'вы':group.curatorName}</span>}</div>{canWrite&&<details className="group-action-menu"><summary aria-label={`Действия с группой ${group.name}`} title="Действия"><More size={20}/></summary><div className="group-action-popover" role="menu"><button role="menuitem" onClick={run(onEdit)}><Pencil size={16}/> Редактировать</button>{group.status==='backlog'&&<button role="menuitem" onClick={run(()=>onStatus('active'))}><Play size={16}/> Запустить</button>}{group.status==='active'&&<button role="menuitem" onClick={run(()=>onStatus('completed'))}><CheckCircle size={16}/> Завершить</button>}{group.status==='completed'&&<button role="menuitem" onClick={run(()=>onStatus('archived'))}><Archive size={16}/> В архив</button>}{group.status==='archived'&&<button role="menuitem" onClick={run(()=>onStatus(group.statusBeforeArchive||'completed'))}><RotateCcw size={16}/> Восстановить</button>}{group.status!=='archived'&&group.status!=='completed'&&<button role="menuitem" onClick={run(onDelete)}><Archive size={16}/> Переместить в архив</button>}</div></details>}</div>
    <div className="editorial-group-dates"><span>Начало <strong>{fullDate(group.startsAt)}</strong></span><span>План <strong>{fullDate(group.endsAt)}</strong></span></div>
    <div className="editorial-group-team"><span className="editorial-group-people">{students.slice(0,4).map(s=><Avatar key={s.id} student={s} size="sm"/>)}</span><span>{plural(students.length,'ученик','ученика','учеников')}</span></div>
    <div className="editorial-group-next"><small>Ближайшая задача</small><strong title={next?.title}>{next?next.title:'Задач пока нет'}</strong></div>
    <div className="editorial-group-footer"><div><strong>{hasTasks?`${value}%`:'—'}</strong><span>{hasTasks?'общий прогресс':serverManaged?'стратегии пока пусты':'план не заполнен'} · {countdown(group)}</span></div><button onClick={onOpen}>Открыть группу</button></div>
  </article>
}

export function GroupDetailPage({data,group,onBack,backLabel='Все группы',onStudent,onNewStudent,onEditGroup,onStatus,canWrite=true}:{data:AppData;group:Group;onBack:()=>void;backLabel?:string;onStudent:(id:string)=>void;onNewStudent:()=>void;onEditGroup:()=>void;onStatus:(s:GroupStatus)=>Promise<void>|void;canWrite?:boolean}) {
  const [stage,setStage]=useState<Stage|'all'>('all')
  const [graduation,setGraduation]=useState(false)
  const [completing,setCompleting]=useState(false)
  // A failure is explained by the notice in App, so the confirmation closes either way.
  const complete=async()=>{try{await onStatus('completed')}catch{return}setGraduation(true);confetti()}
  const all=data.students.filter(s=>s.groupId===group.id)
  const students=all.filter(s=>stage==='all'||(s.stageKnown!==false&&s.stage===stage))
  const hasTasks=data.tasks.some(task=>all.some(student=>student.id===task.studentId))
  return <><button className="back-link" onClick={onBack}><ArrowLeft size={16}/> {backLabel}</button><div className="page-heading group-detail-heading editorial-page-head"><div><div className="eyebrow">{GROUP_STATUS[group.status]} · {fullDate(group.startsAt)} — {fullDate(group.endsAt)}{!canWrite?' · только просмотр':''}</div><h1>{group.name}</h1><p>{plural(all.length,'ученик','ученика','учеников')} · {hasTasks?`Прогресс ${groupProgress(data,group)}%`:'Стратегии пока пусты'}{group.serverBacked?' · встречи и ДЗ доступны в профилях учеников':''}{group.actualEndsAt?` · завершена ${fullDate(group.actualEndsAt)}`:''}</p></div>{canWrite&&<div className="heading-actions"><button className="btn secondary" onClick={onEditGroup}>Редактировать группу</button>{group.status!=='archived'&&<button className="btn dark" onClick={onNewStudent}><Plus size={18}/> Добавить ученика</button>}</div>}</div>
    <div className="roster-head"><div><h2>Ученики <span>{students.length}</span></h2></div><Select aria-label="Фильтр учеников по этапу" value={stage} onChange={e=>setStage(e.target.value as Stage|'all')}><option value="all">Все этапы</option>{STAGES.map(s=><option value={s.id} key={s.id}>{s.number}. {s.label}</option>)}</Select></div>
    {students.length?<div className="editorial-student-list">{students.map(s=><div key={s.id}><StudentCard student={s} data={data} onOpen={()=>onStudent(s.id)}/></div>)}</div>:<div className="profile-empty"><strong>{all.length?'На этом этапе учеников нет':'В группе пока нет учеников'}</strong><p>{all.length?'Выберите другой этап, чтобы увидеть учеников группы':'Добавьте ученика и начните готовить его профиль и стратегию'}</p></div>}
    <div className="group-detail-bar"><span>{countdown(group)}</span>{canWrite&&<div>{group.status==='backlog'&&<button className="btn primary" onClick={()=>onStatus('active')}><Play size={16}/> Запустить группу</button>}{group.status==='active'&&<button className="btn primary" onClick={()=>setCompleting(true)}><CheckCircle size={16}/> Отметить завершённой</button>}{group.status==='completed'&&<><button className="btn secondary" onClick={()=>setGraduation(true)}>🎓 Итоги выпуска</button><button className="btn secondary" onClick={()=>onStatus('archived')}><Archive size={16}/> Переместить в архив</button></>}{group.status==='archived'&&<button className="btn secondary" onClick={()=>onStatus(group.statusBeforeArchive||'completed')}><RotateCcw size={16}/> Восстановить</button>}</div>}</div>
    {group.notes&&<div className="group-notes"><small>Заметки куратора</small><p>{group.notes}</p></div>}
  <CompleteGroupDialog group={completing?group:null} onConfirm={complete} onClose={()=>setCompleting(false)}/>
  <GroupGraduation open={graduation} group={group} students={all.filter(s=>!s.archivedAt)} onClose={()=>setGraduation(false)}/></>
}

function StudentCard({student,data,onOpen}:{student:Student;data:AppData;onOpen:()=>void}) {
  const tasks=studentTasks(data,student.id)
  const next=nearestTask(tasks,data.sections)
  const value=progress(tasks)
  return <button className="editorial-student-row" onClick={onOpen}><span className="student-card-top"><Avatar student={student} size="lg"/></span><span className="editorial-student-identity"><strong>{student.name}</strong><span>{student.archivedAt?'Профиль в архиве':student.stageKnown===false?'Этап не указан':stageLabel(student.stage)} · {positionsLabel(student)||'Позиция не указана'}</span></span><span className="editorial-student-next"><small>Следующая задача</small><strong>{next?next.title:'Пока не назначена'}</strong></span><span className="student-card-bottom"><span>{tasks.length?`${value}% плана`:'Стратегия пока пуста'}</span><span className="student-card-open-label">Открыть профиль</span></span></button>
}
