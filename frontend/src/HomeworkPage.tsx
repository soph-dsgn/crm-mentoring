import { plural } from './plural'
import { searchable } from './searchable'
import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowRightIcon as ArrowRight, CheckIcon as Check, ClipboardTextIcon as ClipboardCopy, ArrowSquareOutIcon as ExternalLink } from '@phosphor-icons/react'
import { copyText } from './clipboard'
import { dateLabel, HOMEWORK_STATUS } from './data'
import type { AppData, Homework } from './types'
import { useCalmMotion } from './motion'
import { safeExternalUrl } from './safeExternalUrl'
import { homeworkActions } from './learning/learningState'

export function HomeworkCard({ homework, onUpdate, onTask, taskExists, onDelete, onRestore, onHistory, focused=false, canWrite=true }: { homework: Homework; onUpdate: (id:string, patch:Partial<Homework>)=>void|Promise<void>; onTask:(id:string)=>void; taskExists:(id:string)=>boolean; onDelete:(id:string)=>void|Promise<void>; onRestore?:(id:string)=>void|Promise<void>; onHistory?:(id:string)=>void|Promise<void>; focused?:boolean; canWrite?:boolean }) {
  const [copied,setCopied] = useState(false)
  const [copyError,setCopyError] = useState('')
  const [pending,setPending]=useState(false)
  const pendingRef=useRef(false)
  const [actionError,setActionError]=useState('')
  const [workUrl,setWorkUrl]=useState(homework.workUrl)
  const [submissionText,setSubmissionText]=useState(homework.submissionText??'')
  const [feedback,setFeedback]=useState(homework.comment)
  const [draftTitle,setDraftTitle]=useState(homework.title)
  const [draftText,setDraftText]=useState(homework.text)
  const [draftDueAt,setDraftDueAt]=useState(homework.dueAt)
  const [draftLink,setDraftLink]=useState(Object.values(homework.links??{})[0]??'')
  const serverLink = Object.values(homework.links??{})[0]??''
  const saved = useRef({
    workUrl: homework.workUrl, submission: homework.submissionText??'', feedback: homework.comment,
    title: homework.title, text: homework.text, dueAt: homework.dueAt, link: serverLink,
  })
  useEffect(() => {
    const previous = saved.current
    const next = {
      workUrl: homework.workUrl, submission: homework.submissionText??'', feedback: homework.comment,
      title: homework.title, text: homework.text, dueAt: homework.dueAt, link: serverLink,
    }
    setWorkUrl(current => current === previous.workUrl ? next.workUrl : current)
    setSubmissionText(current => current === previous.submission ? next.submission : current)
    setFeedback(current => current === previous.feedback ? next.feedback : current)
    setDraftTitle(current => current === previous.title ? next.title : current)
    setDraftText(current => current === previous.text ? next.text : current)
    setDraftDueAt(current => current === previous.dueAt ? next.dueAt : current)
    setDraftLink(current => current === previous.link ? next.link : current)
    saved.current = next
  }, [homework.workUrl, homework.submissionText, homework.comment, homework.title, homework.text, homework.dueAt, serverLink])
  const run=async(action:()=>void|Promise<void>)=>{if(pendingRef.current)return;pendingRef.current=true;setPending(true);setActionError('');try{await action()}catch(error){setActionError(error instanceof Error?error.message:'Не удалось выполнить действие')}finally{pendingRef.current=false;setPending(false)}}
  const copy = async () => { try { await copyText(homework.status==='draft'?draftText:homework.text); if(homework.status==='draft'&&!homework.serverBacked)await onUpdate(homework.id,{status:'issued',issuedAt:new Date().toISOString()}); setCopied(true); setCopyError(''); window.setTimeout(()=>setCopied(false),1800) } catch { setCopyError('Не удалось скопировать. Откройте текст задания и скопируйте его вручную') } }
  const canSubmit=['draft','issued','progress','revision'].includes(homework.status)
  const needsDecision=homework.status==='submitted'
  const safeWorkUrl=safeExternalUrl(homework.workUrl)
  const badDraftLink=Boolean(draftLink&&!safeExternalUrl(draftLink))
  const badWorkUrl=Boolean(workUrl&&!safeExternalUrl(workUrl))
  const draftChanged=draftTitle!==homework.title||draftText!==homework.text||draftLink!==serverLink
  const draftPatch=():Partial<Homework>=>({title:draftTitle,text:draftText,dueAt:draftDueAt&&!draftDueAt.endsWith('Z')&&!/[-+]\d{2}:\d{2}$/.test(draftDueAt)?new Date(draftDueAt).toISOString():draftDueAt,links:draftLink?{...(homework.links??{}),[Object.keys(homework.links??{})[0]??'material']:draftLink}:Object.fromEntries(Object.entries(homework.links??{}).slice(1))})
  const actions=homework.serverBacked?homeworkActions(homework,canWrite):[]
  if(homework.archivedAt)return <article id={`homework-${homework.id}`} className={`homework-card ${focused?'homework-focused':''}`}><div className="homework-card-head"><div><h3>{homework.title}</h3><p>В архиве · {HOMEWORK_STATUS[homework.status]}</p></div>{canWrite&&onRestore&&<button className="btn secondary" disabled={pending} onClick={()=>void run(()=>onRestore(homework.id))}>Восстановить</button>}</div>{actionError&&<p role="alert">{actionError}</p>}<details className="homework-more"><summary>Содержание ДЗ · {plural(homework.items.length,'задача','задачи','задач')}</summary><HomeworkSnapshots homework={homework} onTask={onTask} taskExists={taskExists}/></details></article>
  return <article id={`homework-${homework.id}`} className={`homework-card ${focused?'homework-focused':''}`} aria-busy={pending}>
    <div className="homework-card-head"><div><h3>{homework.title}</h3><p>{HOMEWORK_STATUS[homework.status]}{homework.issuedAt ? `${homework.status==='issued'?'':' · выдано'} ${dateLabel(homework.issuedAt.slice(0,10))}` : ''}</p></div><button className="btn secondary" onClick={copy}><ClipboardCopy size={17}/>{copied?'Скопировано':'Скопировать ДЗ'}</button></div>
    {(copyError||actionError)&&<p role="alert">{copyError||actionError}</p>}
    {homework.serverBacked&&homework.status==='draft'&&canWrite&&<div className="homework-review-fields"><label>Название<input disabled={pending} value={draftTitle} onChange={event=>setDraftTitle(event.target.value)}/></label><label>Текст задания<textarea rows={4} disabled={pending} value={draftText} onChange={event=>setDraftText(event.target.value)}/></label><label>Ссылка к заданию<input type="url" placeholder="https://…" disabled={pending} value={draftLink} onChange={event=>setDraftLink(event.target.value)}/>{badDraftLink&&<LinkHint/>}</label></div>}
    {safeWorkUrl&&<a href={safeWorkUrl} target="_blank" rel="noopener noreferrer" className="text-link homework-work-link">Открыть отправленную работу <ExternalLink size={15} weight="regular"/></a>}
    {needsDecision&&<p className="homework-decision-hint">Проверьте работу и примите её или верните с комментарием</p>}
    {canWrite&&((homework.serverBacked?['issued','progress','revision'].includes(homework.status):canSubmit)||(needsDecision&&!homework.workUrl))&&<div className="homework-review-fields"><label>Ссылка на выполненную работу<input type="url" placeholder="https://…" disabled={pending} value={workUrl} onChange={e=>setWorkUrl(e.target.value)}/>{badWorkUrl&&<LinkHint/>}</label><label>Комментарий к отправке<textarea rows={2} disabled={pending} value={submissionText} onChange={event=>setSubmissionText(event.target.value)} placeholder="Что сделано и на что обратить внимание"/></label></div>}
    {canWrite&&(needsDecision||homework.status==='revision')&&<div className="homework-review-fields"><label>Комментарий куратора<textarea rows={2} placeholder="Что принять или исправить" disabled={pending} value={feedback} onChange={e=>setFeedback(e.target.value)}/></label></div>}
    {homework.status==='accepted'&&homework.comment&&<p className="homework-comment">Комментарий к проверке: {homework.comment}</p>}
    <div className="homework-actions">
      {homework.serverBacked? <>{actions.includes('issue')&&<button className="btn dark" disabled={pending||!draftTitle.trim()||badDraftLink} onClick={()=>void run(()=>onUpdate(homework.id,{...(draftChanged?draftPatch():{}),status:'issued'}))}>Выдать ДЗ</button>}{homework.status==='draft'&&canWrite&&<button className="btn secondary" disabled={pending||!draftTitle.trim()||badDraftLink} onClick={()=>void run(()=>onUpdate(homework.id,draftPatch()))}>Сохранить черновик</button>}{actions.includes('progress')&&<button className="btn secondary" disabled={pending} onClick={()=>void run(()=>onUpdate(homework.id,{status:'progress'}))}>Отметить в работе</button>}{actions.includes('submit')&&<button className="btn dark" disabled={pending||badWorkUrl||(!workUrl&&!submissionText.trim())} onClick={()=>void run(()=>onUpdate(homework.id,{status:'submitted',workUrl,submissionText}))}>Зафиксировать сдачу</button>}{actions.includes('revision')&&<button className="btn secondary" disabled={pending||!feedback.trim()} title={feedback.trim()?undefined:'Напишите в комментарии, что исправить'} onClick={()=>void run(()=>onUpdate(homework.id,{status:'revision',comment:feedback}))}>Вернуть на доработку</button>}{actions.includes('accept')&&<button className="btn dark" disabled={pending} onClick={()=>void run(()=>onUpdate(homework.id,{status:'accepted',comment:feedback}))}><Check size={17}/> Принять работу</button>}</> : <>{(homework.status==='issued'||homework.status==='revision')&&<button className="btn secondary" onClick={()=>onUpdate(homework.id,{status:'progress'})}>Отметить в работе</button>}{canSubmit&&<button className="btn dark" disabled={!safeExternalUrl(workUrl)} title={!safeExternalUrl(workUrl)?'Добавьте корректную ссылку на работу':''} onClick={()=>onUpdate(homework.id,{status:'submitted',submittedAt:new Date().toISOString(),workUrl})}>Отправить на проверку</button>}{needsDecision&&<><button className="btn secondary" onClick={()=>onUpdate(homework.id,{status:'revision',comment:feedback})}>Вернуть на доработку</button><button className="btn dark" onClick={()=>onUpdate(homework.id,{status:'accepted',comment:feedback})}><Check size={17}/> Принять работу</button></>}</>}
    </div>
    <details className="homework-more"><summary>Содержание ДЗ · {plural(homework.items.length,'задача','задачи','задач')}</summary><HomeworkSnapshots homework={homework} onTask={onTask} taskExists={taskExists}/></details>
    {homework.serverBacked&&<details className="homework-more" onToggle={event=>{if(event.currentTarget.open&&onHistory&&!homework.history?.length)void run(()=>onHistory(homework.id))}}><summary>История домашнего задания</summary>{homework.history?.length?<ol className="homework-history">{homework.history.map(item=><li key={item.id}><span>{homeworkHistoryLabel(item.eventType,item.toStatus)}</span><time>{dateLabel(item.createdAt.slice(0,10))}</time></li>)}</ol>:<p>Откройте раздел, чтобы загрузить историю</p>}</details>}
    {homework.submittedAt&&<p className="homework-submitted">Отправлено {dateLabel(homework.submittedAt.slice(0,10))}{homework.reviewedAt?` · проверено ${dateLabel(homework.reviewedAt.slice(0,10))}`:''}</p>}
    {(!homework.serverBacked||actions.includes('archive'))&&<button className="homework-delete" disabled={pending} onClick={()=>void run(()=>onDelete(homework.id))}>{homework.serverBacked?'Переместить в архив':'Переместить в корзину'}</button>}
  </article>
}

const LinkHint=()=><small className="field-hint" role="status">Ссылка должна начинаться с https://</small>

function HomeworkSnapshots({homework,onTask,taskExists}:{homework:Homework;onTask:(id:string)=>void;taskExists:(id:string)=>boolean}){return <><div className="homework-items">{homework.items.map(item=><article className="homework-snapshot" key={item.id??item.taskId}><div><strong>{item.title}</strong>{item.period&&<small>{item.period}</small>}</div>{item.description&&<p>{item.description}</p>}{Boolean(item.materials?.length)&&<ul>{item.materials?.map((material,index)=><li key={`${material}-${index}`}>{material}</li>)}</ul>}{Object.entries(item.links??{}).map(([label,url])=>safeExternalUrl(url)&&<a key={label} href={url} target="_blank" rel="noopener noreferrer">{label} <ExternalLink size={14}/></a>)}{taskExists(item.taskId)?<button onClick={()=>onTask(item.taskId)}>Открыть задачу <ArrowRight size={16}/></button>:<span>Исходная задача недоступна</span>}</article>)}</div>{homework.text&&<pre>{homework.text}</pre>}</>}
function homeworkHistoryLabel(eventType:string,toStatus:Homework['status']|null){if(eventType==='homework_created')return'Черновик создан';if(eventType==='homework_archived')return'Перемещено в архив';if(eventType==='homework_restored')return'Восстановлено';return toStatus?`Статус: ${HOMEWORK_STATUS[toStatus]}`:'Домашнее задание обновлено'}

export default function HomeworkPage({data,onStudent,onTask,onUpdate,onDelete,onRestore,onHistory,serverManaged=false,loading=false,error='',partialErrorCount=0,onRetry,canWriteHomework}:{data:AppData;onStudent:(id:string,homeworkId:string)=>void;onTask:(id:string)=>void;onUpdate:(id:string,patch:Partial<Homework>)=>void|Promise<void>;onDelete:(id:string)=>void|Promise<void>;onRestore:(id:string)=>void|Promise<void>;onHistory?:(id:string)=>void|Promise<void>;serverManaged?:boolean;loading?:boolean;error?:string;partialErrorCount?:number;onRetry?:()=>void;canWriteHomework?:(homework:Homework)=>boolean}) {
  const calm=useCalmMotion()
  const [filter,setFilter] = useState<'all'|'submitted'|'open'|'accepted'|'trash'>('submitted')
  const [search,setSearch] = useState('')
  const inFilter=(h:Homework,key:typeof filter)=>key==='trash'?Boolean(h.deletedAt):!h.deletedAt&&(key==='all'||key==='submitted'&&h.status==='submitted'||key==='accepted'&&h.status==='accepted'||key==='open'&&h.status!=='submitted'&&h.status!=='accepted')
  const query=searchable(search)
  const homeworks = [...data.homeworks].filter(h=>inFilter(h,filter)&&(!query||[data.students.find(s=>s.id===h.studentId)?.name,h.title,h.text].some(value=>value&&searchable(value).includes(query)))).sort((a,b)=>(b.submittedAt||b.issuedAt||b.createdAt).localeCompare(a.submittedAt||a.issuedAt||a.createdAt))
  return <div className="homework-page">
    <div className="page-heading"><div><h1>Домашние задания</h1><p>История заданий и очередь проверок</p></div></div>
    {loading&&<div className="account-state" role="status"><span className="account-spinner"/>Загружаем домашние задания…</div>}
    {error&&<div className="account-state account-state-error" role="alert"><strong>Не удалось загрузить домашние задания</strong><p>{error}</p>{onRetry&&<button className="btn secondary" onClick={onRetry}>Повторить</button>}</div>}
    {partialErrorCount>0&&<div className="account-state account-state-error" role="alert"><strong>Часть заданий недоступна</strong><p>Не удалось загрузить {partialErrorCount} профилей. Доступные данные показаны ниже</p>{onRetry&&<button className="btn secondary" onClick={onRetry}>Повторить</button>}</div>}
    <div className="tabs">{(['submitted','open','accepted','all','trash'] as const).map(key=><button key={key} className={filter===key?'selected':''} onClick={()=>setFilter(key)}>{key==='submitted'?'На проверке':key==='open'?'Не завершены':key==='accepted'?'Приняты':key==='trash'?'Корзина':'Все'} <span>{data.homeworks.filter(h=>inFilter(h,key)).length}</span>{filter===key&&<motion.i className="motion-tab-indicator" layoutId="homework-tab-indicator" transition={calm.tab}/>}</button>)}</div>
    <input className="homework-search" type="search" aria-label="Поиск домашнего задания" placeholder="Найти по ученику или содержимому" value={search} onChange={e=>setSearch(e.target.value)}/>
    {!loading&&(!error||homeworks.length>0)&&(homeworks.length?<div className="homework-list">{homeworks.map(h=>{const s=data.students.find(x=>x.id===h.studentId);const g=data.groups.find(x=>x.id===s?.groupId);return <div key={h.id}>{s?<button className="homework-student" onClick={()=>onStudent(h.studentId,h.id)}>{s.name} · {g?.name||'Группа недоступна'} <span>Открыть профиль <ArrowRight size={15}/></span></button>:<p className="homework-student">Ученик недоступен</p>}<HomeworkCard homework={h} onUpdate={onUpdate} onTask={onTask} taskExists={id=>data.tasks.some(task=>task.id===id)} onDelete={onDelete} onRestore={onRestore} onHistory={onHistory} canWrite={canWriteHomework?canWriteHomework(h):true}/></div>})}</div>:<div className="profile-empty"><strong>{query?'Ничего не найдено':filter==='submitted'?'Проверок пока нет':'Заданий здесь пока нет'}</strong><p>{query?'Попробуйте другое имя или слово из задания':filter==='submitted'?'Сданные работы появятся здесь':serverManaged?'Откройте стратегию ученика, выберите задачи и сформируйте ДЗ':'Откройте локальную стратегию ученика и сформируйте ДЗ'}</p></div>)}
  </div>
}
