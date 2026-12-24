import { useEffect, useMemo, useState } from 'react'
import { MagnifyingGlassIcon as Search, PlusIcon as Plus } from '@phosphor-icons/react'
import Select from '../Select'
import DateField from '../DateField'
import { Dialog } from '../Dialogs'
import { Field } from '../Forms'
import { dateLabel, TASK_PRIORITY, today } from '../data'
import type { AppData } from '../types'
import LinkedText from '../LinkedText'
import { searchable } from '../searchable'
import { ownerRequestsApi, REACTIONS, type OwnerRequestActivityRead, type OwnerRequestInput, type OwnerRequestRead, type OwnerRequestStatus, type Reaction } from '../api/ownerRequests'
import { OWNER_REQUEST_STATUS, ownerRequestErrorMessage, type useOwnerRequests } from './useOwnerRequests'

type Requests = ReturnType<typeof useOwnerRequests>
type Filter = 'open' | 'new' | 'in_progress' | 'closed' | 'all'
const FILTERS: [Filter, string][] = [['open', 'Открытые'], ['new', 'Новые'], ['in_progress', 'В работе'], ['closed', 'Закрытые'], ['all', 'Все']]
const OPEN: OwnerRequestStatus[] = ['new', 'in_progress']
const matches = (filter: Filter, status: OwnerRequestStatus) => filter === 'all' || (filter === 'open' ? OPEN.includes(status) : filter === 'closed' ? !OPEN.includes(status) : status === filter)
const blank: OwnerRequestInput = { title: '', description: '', priority: '', due_date: null, student_id: null, group_id: null }
const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2, '': 3 }

type Action = { to: OwnerRequestStatus; label: string; primary?: boolean; comment?: 'optional' | 'required' }
/** Mirrors the server workflow: Anya runs it, the author can only withdraw or bring back. */
function actionsFor(item: OwnerRequestRead, isOwner: boolean, isAuthor: boolean): Action[] {
  const actions: Action[] = []
  if (isOwner) {
    if (item.status === 'new') actions.push({ to: 'in_progress', label: 'Взять в работу', primary: true })
    if (OPEN.includes(item.status)) actions.push({ to: 'done', label: 'Готово', primary: item.status === 'in_progress', comment: 'optional' }, { to: 'declined', label: 'Отклонить', comment: 'required' })
    if (item.status === 'in_progress') actions.push({ to: 'new', label: 'Вернуть в новые' })
    if (item.status === 'done') actions.push({ to: 'in_progress', label: 'Переоткрыть' })
    if (item.status === 'declined') actions.push({ to: 'new', label: 'Переоткрыть' })
  }
  if (isAuthor) {
    if (OPEN.includes(item.status)) actions.push({ to: 'canceled', label: 'Отменить задачу' })
    if (item.status === 'canceled') actions.push({ to: 'new', label: 'Вернуть в работу Ане', primary: true })
  }
  return actions
}

function dueState(item: OwnerRequestRead): string {
  if (!item.due_date || !OPEN.includes(item.status)) return ''
  return item.due_date < today() ? 'overdue' : item.due_date === today() ? 'today' : ''
}

export default function OwnerRequestsPanel({ data, requests, currentUserId, isOwner, onStudent, focusId = null, onFocused, createKey = 0, onCreateOpened }: {
  /** Bumped by the command palette «Задача Ане» to open the new-request form once. */
  createKey?: number
  onCreateOpened?: () => void
  /** A request to open right away, e.g. from a notification; opened once it is in the list. */
  focusId?: string | null
  onFocused?: () => void
  data: AppData
  requests: Requests
  currentUserId: string
  isOwner: boolean
  onStudent: (id: string) => void
}) {
  const [filter, setFilter] = useState<Filter>(() => isOwner && requests.items.some(item => item.status === 'new') ? 'new' : 'open')
  const [author, setAuthor] = useState('all')
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<{ item: OwnerRequestRead | null; values: OwnerRequestInput } | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const opened = requests.items.find(item => item.id === openId) ?? null
  useEffect(() => { if (createKey > 0) { setDraft({ item: null, values: { ...blank } }); onCreateOpened?.() } }, [createKey, onCreateOpened])
  useEffect(() => {
    if (!focusId || !requests.items.some(item => item.id === focusId)) return
    setOpenId(focusId); setFilter('all'); onFocused?.()
  }, [focusId, onFocused, requests.items])

  const authors = useMemo(() => [...new Map(requests.items.map(item => [item.author_user_id, item.author_name])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'ru')), [requests.items])
  const normalized = searchable(query)
  const studentName = (id: string | null) => data.students.find(item => item.id === id)?.name ?? ''
  const groupName = (id: string | null) => data.groups.find(item => item.id === id)?.name ?? ''
  const visible = requests.items
    .filter(item => matches(filter, item.status) && (author === 'all' || item.author_user_id === author))
    .filter(item => !normalized || [item.title, item.description, item.author_name, studentName(item.student_id)].some(value => searchable(value).includes(normalized)))
    .sort((a, b) => OPEN.includes(a.status) && OPEN.includes(b.status)
      ? PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.created_at.localeCompare(b.created_at)
      : b.updated_at.localeCompare(a.updated_at))
  const count = (value: Filter) => requests.items.filter(item => matches(value, item.status) && (author === 'all' || item.author_user_id === author)).length

  if (requests.status === 'loading') return <div className="account-state" role="status"><span className="account-spinner"/>Загружаем задачи…</div>
  if (requests.status === 'error') return <div className="account-state account-state-error" role="alert"><strong>Не удалось загрузить задачи</strong><p>{ownerRequestErrorMessage(requests.error)}</p><button className="btn secondary" onClick={() => void requests.load()}>Повторить</button></div>

  return <div className="owner-requests">
    <div className="owner-requests-toolbar">
      <div className="tabs approval-tabs" role="tablist" aria-label="Статус задачи">{FILTERS.map(([value, label]) => <button key={value} role="tab" aria-selected={filter === value} className={filter === value ? 'selected' : ''} onClick={() => setFilter(value)}>{label} <span>{count(value)}</span></button>)}</div>
      <button className="btn dark" onClick={() => setDraft({ item: null, values: { ...blank } })}><Plus size={18}/> Новая задача</button>
    </div>
    <div className="approval-filters">
      <label><Search size={17} weight="regular"/><input aria-label="Поиск задач" value={query} onChange={event => setQuery(event.target.value)} placeholder="Название, описание, автор или ученик"/></label>
      {isOwner && <Select aria-label="Фильтр по автору" value={author} onChange={event => setAuthor(event.target.value)}><option value="all">Все авторы</option>{authors.map(([id, name]) => <option key={id} value={id}>{id === currentUserId ? `${name} (вы)` : name}</option>)}</Select>}
    </div>
    {visible.length ? <div className="owner-request-list">{visible.map(item => {
      const due = dueState(item)
      return <button key={item.id} className={`owner-request-row status-${item.status}`} onClick={() => setOpenId(item.id)}>
        <span className="owner-request-main"><strong>{item.title}</strong><small>{isOwner ? `${item.author_name} · ` : ''}{[studentName(item.student_id), groupName(item.group_id)].filter(Boolean).join(' · ') || 'Без привязки'}</small></span>
        <span className="owner-request-meta">
          {item.priority && <span className={`owner-request-priority priority-${item.priority}`}>{TASK_PRIORITY[item.priority]}</span>}
          {item.due_date && <span className={`owner-request-due ${due}`}>{due === 'overdue' ? 'Просрочено · ' : due === 'today' ? 'Сегодня · ' : 'До '}{dateLabel(item.due_date)}</span>}
          <span className="approval-status">{OWNER_REQUEST_STATUS[item.status]}</span>
        </span>
      </button>
    })}</div> : <div className="profile-empty"><strong>{requests.items.length ? 'Здесь пусто' : isOwner ? 'Кураторы пока ничего не поручили' : 'Вы ещё не ставили задач Ане'}</strong><p>{requests.items.length ? 'Выберите другую вкладку или сбросьте фильтры' : 'Например: «Созвон с учеником» или «Перевести ученика в другую группу». Нажмите «Новая задача»'}</p></div>}

    <RequestForm draft={draft} data={data} onClose={() => setDraft(null)} onSave={async values => {
      if (draft?.item) await requests.update(draft.item, values)
      else setOpenId((await requests.create(values)).id)
      setDraft(null)
    }}/>
    {opened && <RequestDetail key={opened.id} item={opened} data={data} requests={requests} isOwner={isOwner} isAuthor={opened.author_user_id === currentUserId} onClose={() => setOpenId(null)} onStudent={id => { setOpenId(null); onStudent(id) }} onEdit={() => setDraft({ item: opened, values: { title: opened.title, description: opened.description, priority: opened.priority, due_date: opened.due_date, student_id: opened.student_id, group_id: opened.group_id } })}/>}
  </div>
}

function RequestForm({ draft, data, onClose, onSave }: { draft: { item: OwnerRequestRead | null; values: OwnerRequestInput } | null; data: AppData; onClose: () => void; onSave: (values: OwnerRequestInput) => Promise<void> }) {
  const [values, setValues] = useState<OwnerRequestInput>(blank)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (draft) { setValues(draft.values); setError('') } }, [draft])
  const set = (patch: Partial<OwnerRequestInput>) => setValues(current => ({ ...current, ...patch }))
  const students = [...data.students].filter(item => !item.archivedAt).sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  const submit = async () => {
    if (!values.title.trim() || pending) return
    setPending(true); setError('')
    try { await onSave({ ...values, title: values.title.trim() }) } catch (reason) { setError(ownerRequestErrorMessage(reason)) } finally { setPending(false) }
  }
  return <Dialog open={Boolean(draft)} title={draft?.item ? 'Редактировать задачу' : 'Новая задача для Ани'} description={draft?.item ? undefined : 'Аня увидит задачу в разделе «Задачи Ани» и ответит здесь же'} onClose={onClose} dismissible={!pending} wide>
    <form className="form owner-request-form" onSubmit={event => { event.preventDefault(); void submit() }}>
      <Field label="Название"><input required autoFocus maxLength={255} disabled={pending} value={values.title} onChange={event => set({ title: event.target.value })} placeholder="Например, созвон с учеником"/></Field>
      <Field label="Описание"><textarea rows={6} disabled={pending} value={values.description} onChange={event => set({ description: event.target.value })} placeholder="Контекст, что нужно сделать и к какому сроку"/></Field>
      <div className="form-grid">
        <Field label="Приоритет"><Select disabled={pending} value={values.priority} onChange={event => set({ priority: event.target.value as OwnerRequestInput['priority'] })}>{Object.entries(TASK_PRIORITY).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
        <Field label="Срок"><DateField disabled={pending} value={values.due_date ?? ''} onChange={value => set({ due_date: value || null })}/></Field>
        <Field label="Ученик"><Select disabled={pending} value={values.student_id ?? ''} onChange={event => { const student = data.students.find(item => item.id === event.target.value); set({ student_id: student?.id ?? null, group_id: student?.groupId || values.group_id }) }}><option value="">Не выбран</option>{students.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
        <Field label="Группа"><Select disabled={pending} value={values.group_id ?? ''} onChange={event => set({ group_id: event.target.value || null })}><option value="">Не выбрана</option>{data.groups.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="btn secondary" disabled={pending} onClick={onClose}>Отмена</button><button className="btn dark" disabled={pending || !values.title.trim()}>{pending ? 'Сохраняем…' : draft?.item ? 'Сохранить' : 'Поставить задачу'}</button></div>
    </form>
  </Dialog>
}

function RequestDetail({ item, data, requests, isOwner, isAuthor, onClose, onStudent, onEdit }: { item: OwnerRequestRead; data: AppData; requests: Requests; isOwner: boolean; isAuthor: boolean; onClose: () => void; onStudent: (id: string) => void; onEdit: () => void }) {
  const [activity, setActivity] = useState<OwnerRequestActivityRead[] | null>(null)
  const [activityError, setActivityError] = useState('')
  const [comment, setComment] = useState('')
  const [decision, setDecision] = useState<Action | null>(null)
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [thanked, setThanked] = useState(false)
  const student = data.students.find(entry => entry.id === item.student_id)
  const group = data.groups.find(entry => entry.id === item.group_id)
  const canEdit = isOwner ? OPEN.includes(item.status) : isAuthor && item.status === 'new'

  const reload = () => ownerRequestsApi.activity(item.id).then(setActivity, reason => setActivityError(ownerRequestErrorMessage(reason)))
  useEffect(() => { void reload() }, [item.id, item.version]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (action: () => Promise<unknown>) => {
    if (pending) return
    setPending(true); setError('')
    try { await action(); setDecision(null); setReason(''); await reload() } catch (failure) { setError(ownerRequestErrorMessage(failure)) } finally { setPending(false) }
  }
  // Reactions update one comment in place; a failed one just leaves the thread as it was.
  const react = (entry: OwnerRequestActivityRead, emoji: Reaction) => { void ownerRequestsApi.react(item.id, entry.id, emoji).then(next => setActivity(current => current?.map(row => row.id === next.id ? next : row) ?? current)).catch(() => undefined) }
  const thank = () => { void ownerRequestsApi.thank(item.id).then(() => setThanked(true)).catch(failure => setError(ownerRequestErrorMessage(failure))) }
  const move = (action: Action, text = '') => void run(() => requests.transition(item, action.to, text.trim() || undefined))

  return <Dialog open title={item.title} description={`${OWNER_REQUEST_STATUS[item.status]} · ${item.author_name} · создана ${dateLabel(item.created_at.slice(0, 10))}`} onClose={onClose} dismissible={!pending} wide>
    <div className="owner-request-detail">
      <dl className="owner-request-facts">
        <div><dt>Приоритет</dt><dd>{TASK_PRIORITY[item.priority]}</dd></div>
        <div><dt>Срок</dt><dd>{item.due_date ? dateLabel(item.due_date) : 'Не указан'}</dd></div>
        <div><dt>Ученик</dt><dd>{student ? <button className="text-link" onClick={() => onStudent(student.id)}>{student.name}</button> : 'Не выбран'}</dd></div>
        <div><dt>Группа</dt><dd>{group ? `${group.name}${group.curatorName ? ` · ${group.curatorName}` : ''}` : 'Не выбрана'}</dd></div>
      </dl>
      <div className="owner-request-description">{item.description ? <LinkedText text={item.description}/> : <span className="muted">Описание не заполнено</span>}</div>
      {item.resolution && <div className="approval-note"><small>{item.status === 'declined' ? 'Почему отклонена' : 'Ответ Ани'}</small><p><LinkedText text={item.resolution}/></p></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!decision && <div className="approval-actions">
        {actionsFor(item, isOwner, isAuthor).map(action => <button key={action.to + action.label} className={`btn ${action.primary ? 'dark' : 'secondary'}`} disabled={pending} onClick={() => action.comment ? setDecision(action) : move(action)}>{action.label}</button>)}
        {canEdit && <button className="btn secondary" disabled={pending} onClick={onEdit}>Редактировать</button>}
        {isOwner && !isAuthor && <button className="btn secondary thanks-button" disabled={thanked} onClick={thank}>{thanked ? 'Спасибо отправлено ✓' : 'Сказать спасибо 🙏'}</button>}
      </div>}
      {decision && <form className="approval-reply" onSubmit={event => { event.preventDefault(); if (decision.comment !== 'required' || reason.trim()) move(decision, reason) }}>
        <label className="approval-comment">{decision.comment === 'required' ? 'Почему отклоняете' : 'Ответ для куратора (необязательно)'}<textarea autoFocus rows={3} value={reason} onChange={event => setReason(event.target.value)} placeholder="Куратор увидит этот ответ"/></label>
        <div className="approval-actions"><button type="button" className="btn secondary" disabled={pending} onClick={() => setDecision(null)}>Отмена</button><button className="btn dark" disabled={pending || (decision.comment === 'required' && !reason.trim())}>{pending ? 'Сохраняем…' : decision.label}</button></div>
      </form>}
      <section className="owner-request-thread" aria-label="История и комментарии">
        <h3>История и комментарии</h3>
        {activityError && <p className="form-error" role="alert">{activityError}</p>}
        {activity === null && !activityError && <p className="muted">Загружаем…</p>}
        {activity?.length === 0 && <p className="muted">Пока без комментариев — можно начать разговор первым</p>}
        {activity?.map(entry => <article key={entry.id} className={`owner-request-entry ${entry.kind}`}>
          <header><strong>{entry.author_name}</strong><time dateTime={entry.created_at}>{new Date(entry.created_at.endsWith('Z') || entry.created_at.includes('+') ? entry.created_at : `${entry.created_at}Z`).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time></header>
          {entry.kind === 'status' && entry.to_status && <p className="owner-request-transition">{entry.from_status ? `${OWNER_REQUEST_STATUS[entry.from_status]} → ` : ''}{OWNER_REQUEST_STATUS[entry.to_status]}</p>}
          {entry.body && <p><LinkedText text={entry.body}/></p>}
          {entry.kind === 'comment' && <div className="owner-request-reactions" role="group" aria-label="Реакции">{REACTIONS.map(emoji => { const summary = entry.reactions?.find(row => row.emoji === emoji); return <button key={emoji} type="button" className={summary?.mine ? 'mine' : ''} aria-pressed={Boolean(summary?.mine)} aria-label={`${emoji} ${summary?.count ?? 0}`} onClick={() => react(entry, emoji)}><span aria-hidden="true">{emoji}</span>{summary?.count ? <small>{summary.count}</small> : null}</button> })}</div>}
        </article>)}
        <form className="owner-request-comment" onSubmit={event => { event.preventDefault(); const body = comment.trim(); if (body) void run(async () => { await ownerRequestsApi.comment(item.id, body); setComment('') }) }}>
          <textarea aria-label="Комментарий" rows={2} value={comment} disabled={pending} onChange={event => setComment(event.target.value)} placeholder="Уточнение, вопрос или ответ"/>
          <button className="btn secondary" disabled={pending || !comment.trim()}>Комментировать</button>
        </form>
      </section>
    </div>
  </Dialog>
}
