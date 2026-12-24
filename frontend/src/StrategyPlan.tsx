import { useEffect, useRef, useState } from 'react'
import { ArrowDownIcon as ArrowDown, ArrowUpIcon as ArrowUp, CaretDownIcon as ChevronDown, CopySimpleIcon as CopySimple, FileArrowUpIcon as FileArrowUp, PencilSimpleIcon as Pencil, PlusIcon as Plus, TrashIcon as Trash } from '@phosphor-icons/react'
import Select from './Select'
import TaskCard from './TaskCard'
import { copyText } from './clipboard'
import { APPROVAL_STATUS, dateLabel, homeworkDescription, homeworkText, REVIEW_STATUS, STUDY_STATUS, taskColumn, today, stageLabel } from './data'
import type { Homework, StrategySection, StrategyTask, Student, StudyStatus } from './types'
import { ConfirmDialog, DeleteConfirmDialog, Dialog, InputDialog, NoticeDialog } from './Dialogs'
import { strategyErrorMessage, studyStatusOptions } from './strategies/strategyState'
import { parseTaskLines } from './strategies/taskLines'

type Props = {
  student: Student; groupName: string; sections: StrategySection[]; tasks: StrategyTask[]
  onOpenTask: (id:string)=>void; onStatus: (id:string,status:StudyStatus)=>void; canEdit?: boolean; serverManaged?: boolean; hasStrategy?: boolean
  onAddTask: (sectionId:string)=>void
  onAddSection: (title:string)=>void|Promise<void>; onRenameSection: (id:string,title:string)=>void|Promise<void>
  onDeleteSection: (id:string)=>void|Promise<void>; onMoveTask: (task:StrategyTask,delta:number)=>void
  onMoveSection?: (section:StrategySection,delta:number)=>void; onCreateStrategy?:()=>void; onImportStrategy?:()=>void; onTemplateStrategy?:()=>void; onSaveTemplate?:()=>void
  onRestoreTask?: (task:StrategyTask)=>void; onDeleteTask?: (task:StrategyTask)=>void
  onChangeSection: (id:string,sectionId:string)=>void
  onGenerate: (ids:string[],title:string,text:string)=>string|Promise<string>
  /** The student's homeworks: an identical draft is reopened, a task already handed out needs a confirmation. */
  homeworks?: Homework[]
  onUpdateHomework: (id:string,patch:Partial<Homework>)=>void|Promise<void>
  /** Creates plain tasks from titles: the fast way to fill a strategy right in the CRM. */
  onQuickAdd?: (sectionId:string,titles:string[])=>Promise<void>
  /** Changing this value focuses the first section's quick-add field (new student, «Заполнить в CRM»). */
  quickFillKey?: number
}

function QuickAdd({sectionTitle,onAdd,focusKey}:{sectionTitle:string;onAdd:(titles:string[])=>Promise<void>;focusKey:number}) {
  const [text,setText]=useState('')
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  const field=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{if(focusKey>0){field.current?.focus();field.current?.scrollIntoView({block:'center'})}},[focusKey])
  const titles=parseTaskLines(text)
  const submit=async()=>{
    if(!titles.length||pending)return
    setPending(true);setError('')
    try{await onAdd(titles);setText('');requestAnimationFrame(()=>field.current?.focus())}
    catch(failure){setError(strategyErrorMessage(failure))}
    finally{setPending(false)}
  }
  return <form className="study-quick-add" onSubmit={event=>{event.preventDefault();void submit()}}>
    <Plus size={16} weight="regular"/>
    <textarea ref={field} rows={Math.min(8,Math.max(1,text.split('\n').length))} aria-label={`Новые задачи в разделе ${sectionTitle}`} placeholder="Новая задача — Enter. Можно вставить список, по задаче на строку" value={text} disabled={pending} onChange={event=>setText(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();void submit()}}}/>
    {titles.length>0&&<button className="btn secondary" type="submit" disabled={pending}>{pending?'Добавляем…':titles.length>1?`Добавить ${titles.length}`:'Добавить'}</button>}
    {error&&<p role="alert">{error}</p>}
  </form>
}

export default function StrategyPlan({student,sections,tasks,onOpenTask,onStatus,onAddTask,onAddSection,onRenameSection,onDeleteSection,onMoveTask,onMoveSection,onChangeSection,onGenerate,onUpdateHomework,canEdit=true,serverManaged=false,hasStrategy=true,onCreateStrategy,onImportStrategy,onTemplateStrategy,onSaveTemplate,onRestoreTask,onDeleteTask,onQuickAdd,quickFillKey=0,homeworks=[]}:Props) {
  const [focusRequest,setFocusRequest] = useState(quickFillKey)
  useEffect(()=>{if(quickFillKey)setFocusRequest(quickFillKey)},[quickFillKey])
  const [collapsed,setCollapsed] = useState<string[]>([])
  const [statusFilter,setStatusFilter] = useState<StudyStatus|'all'>('all')
  const [archiveOpen,setArchiveOpen] = useState(false)
  const [selected,setSelected] = useState<string[]>([])
  const [newSection,setNewSection] = useState('')
  const [addingSection,setAddingSection] = useState(false)
  const [sectionError,setSectionError] = useState('')
  const addingSectionRef = useRef(false)
  const [draftId,setDraftId] = useState('')
  const [renameSection,setRenameSection]=useState<StrategySection|null>(null)
  const [deleteSection,setDeleteSection]=useState<StrategySection|null>(null)
  const [sectionNotice,setSectionNotice]=useState(false)
  const [draftText,setDraftText] = useState('')
  const [copied,setCopied] = useState(false)
  const [copyError,setCopyError] = useState('')
  const [draftPending,setDraftPending] = useState(false)
  const [repeated,setRepeated] = useState<string[]>([])
  const draftPendingRef=useRef(false)
  const archived = tasks.filter(task=>task.archivedAt).sort((a,b)=>(b.archivedAt||'').localeCompare(a.archivedAt||''))
  const liveTasks = tasks.filter(task=>!task.archivedAt)
  const statusCounts = Object.fromEntries((['not_started','in_progress','hold','done'] as StudyStatus[]).map(status=>[status,liveTasks.filter(task=>task.studyStatus===status).length])) as Record<StudyStatus,number>
  const ordered = [...sections].sort((a,b)=>a.order-b.order)
  const sectionOrder = new Map(ordered.map((section,index)=>[section.id,index]))
  const unsectioned = tasks.filter(task=>!sectionOrder.has(task.sectionId))
  const displaySections = unsectioned.length ? [...ordered,{id:'__unsorted',studentId:student.id,title:'Без раздела',order:999999,createdAt:''}] : ordered
  const sourceFile = tasks.find(task=>task.sourceFile)?.sourceFile

  const toggle = (id:string) => setSelected(ids=>ids.includes(id)?ids.filter(value=>value!==id):[...ids,id])
  const submitSection = async () => {
    if (!newSection.trim() || addingSectionRef.current) return
    addingSectionRef.current = true
    setAddingSection(true)
    setSectionError('')
    try {
      await onAddSection(newSection.trim())
      setNewSection('')
    } catch (error) {
      setSectionError(strategyErrorMessage(error))
    } finally {
      addingSectionRef.current = false
      setAddingSection(false)
    }
  }
  const generate = async (confirmed=false) => {
    const chosen=tasks.filter(task=>selected.includes(task.id)).sort((a,b)=>(sectionOrder.get(a.sectionId)??999999)-(sectionOrder.get(b.sectionId)??999999)||a.order-b.order)
    if (!chosen.length||draftPendingRef.current) return
    const sameDraft=homeworks.find(homework=>!homework.deletedAt&&homework.status==='draft'&&homework.items.length===chosen.length&&homework.items.every(item=>selected.includes(item.taskId)))
    if(sameDraft){setDraftId(sameDraft.id);setDraftText(sameDraft.text);setCopied(false);setCopyError('');return}
    const handedOut=new Set(homeworks.filter(homework=>!homework.deletedAt&&!['draft','accepted'].includes(homework.status)).flatMap(homework=>homework.items.map(item=>item.taskId)))
    const again=chosen.filter(task=>handedOut.has(task.id))
    if(again.length&&!confirmed){setRepeated(again.map(task=>task.title));return}
    const items=chosen.map(task=>({taskId:task.id,title:task.title,description:homeworkDescription(task),url:task.url,materials:[...task.materials],dueAt:task.dueAt,priority:task.priority??''}))
    const message=homeworkText('✳️ Домашнее задание',items)
    draftPendingRef.current=true;setDraftPending(true);setCopyError('')
    try { const id=await onGenerate(chosen.map(task=>task.id),`Домашнее задание · ${dateLabel(today())}`,message);if(id){setDraftId(id);setDraftText(message);setCopied(false)} }
    catch { setCopyError('Не удалось создать черновик. Обновите данные и повторите попытку') }
    finally { draftPendingRef.current=false;setDraftPending(false) }
  }
  const copy = async () => {
    if(draftPendingRef.current)return
    draftPendingRef.current=true;setDraftPending(true)
    try {
      await copyText(draftText)
      await onUpdateHomework(draftId,{text:draftText})
      setCopied(true); setCopyError(''); setSelected([])
    } catch { setCopyError('Не удалось скопировать или сохранить текст. Черновик остаётся в истории') }
    finally { draftPendingRef.current=false;setDraftPending(false) }
  }

  if(serverManaged&&!hasStrategy)return <div className="study-plan"><div className="profile-empty"><strong>Стратегия пока не создана</strong><p>{canEdit?'Импортируйте стратегию из Notion или создайте пустую и добавьте разделы вручную':'Куратор ещё не создал стратегию для этого профиля'}</p>{canEdit&&<div className="profile-empty-actions">{onImportStrategy&&<button className="btn dark" onClick={onImportStrategy}><FileArrowUp size={17}/> Импортировать из Notion</button>}{serverManaged&&onTemplateStrategy&&<button className="btn secondary" onClick={onTemplateStrategy}><CopySimple size={17}/> Из шаблона</button>}{onCreateStrategy&&<button className="btn secondary" onClick={onCreateStrategy}>Создать пустую</button>}</div>}</div></div>

  return <div className="study-plan">
    <div className="study-plan-head">
      <div className="study-plan-identity"><div><h2>Индивидуальная стратегия</h2><p>{student.stageKnown===false?'Этап не указан':stageLabel(student.stage)}</p></div></div>
      {onSaveTemplate&&tasks.length>0&&selected.length===0&&<button className="btn secondary" onClick={onSaveTemplate}><CopySimple size={17}/> Сохранить как шаблон</button>}
      {selected.length>0&&<button className="btn dark" disabled={draftPending} onClick={()=>void generate()}>{draftPending?'Создаём черновик…':`Сформировать ДЗ · ${selected.length}`}</button>}
    </div>
    {sourceFile&&<p className="study-source">Исходный PDF хранится у оператора</p>}
    {canEdit&&tasks.length===0&&ordered.length>0&&(onImportStrategy||onQuickAdd||onTemplateStrategy)&&<div className="study-start" role="group" aria-label="Как заполнить стратегию">
      <div><strong>Стратегия пока пуста</strong><p>Выберите способ заполнения. Базовые этапы уже созданы</p></div>
      <div className="study-start-actions">{onQuickAdd&&<button className="btn dark" onClick={()=>{setCollapsed([]);setFocusRequest(value=>value+1)}}><Pencil size={17}/> Заполнить в CRM</button>}{serverManaged&&onImportStrategy&&<button className="btn secondary" onClick={onImportStrategy}><FileArrowUp size={17}/> Импортировать из Notion</button>}{serverManaged&&onTemplateStrategy&&<button className="btn secondary" onClick={onTemplateStrategy}><CopySimple size={17}/> Из шаблона</button>}</div>
    </div>}
    {liveTasks.length>0&&<div className="study-filters" role="group" aria-label="Фильтр по статусу задач">{(['all','not_started','in_progress','hold','done'] as const).map(status=><button key={status} type="button" aria-pressed={statusFilter===status} className={statusFilter===status?'selected':''} onClick={()=>setStatusFilter(status)}>{status==='all'?'Все':STUDY_STATUS[status]}<span>{status==='all'?liveTasks.length:statusCounts[status]}</span></button>)}</div>}
    {displaySections.length ? <div className="study-section-list">{displaySections.map(section=>{
      const allMembers=liveTasks.filter(task=>section.id==='__unsorted'?!sectionOrder.has(task.sectionId):task.sectionId===section.id).sort((a,b)=>a.order-b.order)
      const members=statusFilter==='all'?allMembers:allMembers.filter(task=>task.studyStatus===statusFilter)
      if(statusFilter!=='all'&&!members.length)return null
      const closed=collapsed.includes(section.id)
      return <section className="study-section" key={section.id}>
        <div className="study-section-head">
          <button className="study-section-toggle" aria-expanded={!closed} onClick={()=>setCollapsed(ids=>ids.includes(section.id)?ids.filter(id=>id!==section.id):[...ids,section.id])}><ChevronDown size={18} className={closed?'closed':''}/><strong>{section.title}</strong><span>{allMembers.filter(task=>taskColumn(task)==='done').length} / {allMembers.length}</span></button>
          {canEdit&&section.id!=='__unsorted'&&<div className="study-section-actions">{serverManaged&&onMoveSection&&<><button disabled={ordered[0]?.id===section.id} aria-label={`Переместить раздел выше: ${section.title}`} onClick={()=>onMoveSection(section,-1)}><ArrowUp size={15}/> Выше</button><button disabled={ordered[ordered.length-1]?.id===section.id} aria-label={`Переместить раздел ниже: ${section.title}`} onClick={()=>onMoveSection(section,1)}><ArrowDown size={15}/> Ниже</button></>}<button className="study-add-task" onClick={()=>onAddTask(section.id)}><Plus size={15} weight="regular"/> Добавить задачу</button><button onClick={()=>setRenameSection(section)}><Pencil size={15} weight="regular"/> Переименовать</button><button onClick={()=>allMembers.length||tasks.some(task=>task.sectionId===section.id)?setSectionNotice(true):setDeleteSection(section)}><Trash size={15} weight="regular"/> Удалить</button></div>}
        </div>
        {!closed&&<div className="study-section-body">
          {members.map((task,index)=>{
            const reviewing=task.reviewStatus==='pending'||task.reviewStatus==='revision'
            const badge=<>{reviewing&&<small className="study-review">{REVIEW_STATUS[task.reviewStatus]}</small>}{task.approvalStatus==='revision'&&<small className="study-review">{APPROVAL_STATUS.revision}</small>}</>
            const actions=canEdit&&!task.archivedAt?<><div className="study-task-actions"><button disabled={index===0} aria-label={`Переместить выше: ${task.title}`} title="Выше" onClick={()=>onMoveTask(task,-1)}><ArrowUp size={15} weight="regular"/></button><button disabled={index===members.length-1} aria-label={`Переместить ниже: ${task.title}`} title="Ниже" onClick={()=>onMoveTask(task,1)}><ArrowDown size={15} weight="regular"/></button></div>{ordered.length>1&&<Select disabled={task.reviewStatus==='pending'||task.reviewStatus==='revision'} className="study-move" aria-label={`Раздел задачи: ${task.title}`} value={sectionOrder.has(task.sectionId)?task.sectionId:''} onChange={event=>onChangeSection(task.id,event.target.value)}>{ordered.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</Select>}</>:undefined
            const taskBadge=<>{task.archivedAt&&<small className="study-review">В архиве</small>}{badge}</>
            return <div key={task.id}><TaskCard task={task} selected={selected.includes(task.id)} onSelect={canEdit&&!task.archivedAt&&task.studyStatus!=='done'?()=>toggle(task.id):undefined} onOpen={()=>onOpenTask(task.id)} onStatus={status=>onStatus(task.id,status)} statusDisabled={!canEdit||Boolean(task.archivedAt)||reviewing} statusTitle={task.archivedAt?'Сначала восстановите задачу':reviewing?'Статус изменится после проверки домашнего задания':undefined} selectionSlot={canEdit} statusOptions={task.serverBacked?studyStatusOptions(task.studyStatus):undefined} badge={taskBadge} actions={actions}/></div>
          })}
          {canEdit&&onQuickAdd&&section.id!=='__unsorted'&&statusFilter==='all'&&<QuickAdd sectionTitle={section.title} focusKey={section.id===ordered[0]?.id?focusRequest:0} onAdd={titles=>onQuickAdd(section.id,titles)}/>}
        </div>}
      </section>
    })}</div> : <div className="profile-empty"><strong>Стратегия пока пуста</strong><p>{canEdit?'Импортируйте стратегию из Notion или добавьте первый раздел вручную':'Куратор ещё не заполнил стратегию'}</p>{canEdit&&serverManaged&&onImportStrategy&&<button className="btn dark" onClick={onImportStrategy}><FileArrowUp size={17}/> Импортировать из Notion</button>}</div>}
    {archived.length>0&&<section className="study-archive"><button className="study-section-toggle" aria-expanded={archiveOpen} onClick={()=>setArchiveOpen(value=>!value)}><ChevronDown size={18} className={archiveOpen?'':'closed'}/><strong>Архив задач</strong><span>{archived.length}</span></button>{archiveOpen&&<div className="study-archive-body"><p className="study-archive-hint">Задачи в архиве не видны в стратегии. Удалить навсегда можно только отсюда</p>{archived.map(task=><div className="study-archive-row" key={task.id}><button className="study-archive-title" onClick={()=>onOpenTask(task.id)}><strong>{task.title}</strong><small>{sections.find(item=>item.id===task.sectionId)?.title||'Без раздела'} · {STUDY_STATUS[task.studyStatus]}</small></button>{canEdit&&<div className="study-archive-actions">{onRestoreTask&&<button className="btn secondary" onClick={()=>onRestoreTask(task)}>Восстановить</button>}{onDeleteTask&&<button className="btn danger" onClick={()=>onDeleteTask(task)}><Trash size={15}/> Удалить навсегда</button>}</div>}</div>)}</div>}</section>}
    {canEdit&&<form className="study-new-section" onSubmit={event=>{event.preventDefault();void submitSection()}}><input aria-label="Название нового раздела" placeholder="Название нового раздела" disabled={addingSection} maxLength={255} value={newSection} onChange={event=>setNewSection(event.target.value)}/><button className="btn secondary" type="submit" disabled={addingSection||!newSection.trim()}><Plus size={16} weight="regular"/> Добавить раздел</button></form>}
    {sectionError&&<p role="alert">{sectionError}</p>}
    <Dialog open={Boolean(draftId)} title="Домашнее задание" onClose={()=>{if(!draftPending)setDraftId('')}} dismissible={!draftPending} wide><div className="form"><p>Черновик сохранён в истории ученика. Отредактируйте сообщение и скопируйте его для Telegram</p><textarea className="homework-preview-text" aria-label="Текст домашнего задания" readOnly={copied||draftPending} rows={Math.min(20,Math.max(9,selected.length*4))} value={draftText} onChange={event=>{setDraftText(event.target.value);if(!serverManaged)void onUpdateHomework(draftId,{text:event.target.value})}}/>{copied&&<p>Текст сохранён и скопирован. Выдайте ДЗ в профиле ученика</p>}{copyError&&<p role="alert">{copyError}</p>}<div className="dialog-actions"><button className="btn secondary" disabled={draftPending} onClick={()=>setDraftId('')}>Закрыть</button><button className="btn dark" disabled={draftPending||copied} onClick={()=>void copy()}>{draftPending?'Сохраняем…':copied?'Скопировано':'Скопировать текст'}</button></div></div></Dialog>
    <InputDialog open={Boolean(renameSection)} title="Переименовать раздел" label="Название раздела" initialValue={renameSection?.title||''} onConfirm={title=>renameSection ? onRenameSection(renameSection.id,title) : undefined} onClose={()=>setRenameSection(null)}/>
    <DeleteConfirmDialog open={Boolean(deleteSection)} title="Удалить раздел?" description={`Раздел «${deleteSection?.title||''}» будет удалён`} confirmLabel="Удалить раздел" getErrorMessage={strategyErrorMessage} onConfirm={()=>deleteSection ? onDeleteSection(deleteSection.id) : undefined} onClose={()=>setDeleteSection(null)}/>
    <ConfirmDialog open={repeated.length>0} title="Выдать задачи ещё раз?" description={`Уже есть в незавершённом ДЗ: ${repeated.map(title=>`«${title}»`).join(', ')}. Сдать задачу можно только в одном из них`} confirmLabel="Всё равно сформировать" onConfirm={()=>{setRepeated([]);void generate(true)}} onClose={()=>setRepeated([])}/>
    <NoticeDialog open={sectionNotice} title="Раздел пока нельзя удалить" description="Сначала переместите задачи в другой раздел" onClose={()=>setSectionNotice(false)}/>
  </div>
}
