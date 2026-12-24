import { useEffect, useRef, useState } from 'react'
import { TrashIcon as Trash, WarningCircleIcon as WarningCircle } from '@phosphor-icons/react'
import type { StrategyTemplateApplyResult, StrategyTemplateRead, StrategyTemplateSource } from '../api/contracts'
import { ApiError } from '../api/http'
import { strategiesApi } from '../api/strategies'
import { dateLabel } from '../data'
import { Dialog } from '../Dialogs'
import { Field } from '../Forms'
import Select from '../Select'
import type { Student } from '../types'
import { countLabel } from './strategyImportState'

function templateErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback
  switch (error.code) {
    case 'connection_error': return 'Нет соединения с сервером. Проверьте интернет и повторите попытку'
    case 'strategy_not_empty': return 'В стратегии уже есть задачи. Шаблон можно применить, пока этапы пустые'
    case 'strategy_empty': return 'В стратегии пока нет задач — сохранять нечего'
    case 'template_empty': return 'В выбранной стратегии нет задач'
    case 'not_found': return 'Шаблон или ученик больше недоступны. Обновите список'
    case 'curator_assignment_changed': return 'Назначение куратора изменилось. Обновите страницу'
    case 'forbidden': return 'Удалить шаблон может только его автор или владелец'
    default: return fallback
  }
}

const taskCount = (count: number) => countLabel(count, 'задача', 'задачи', 'задач')

type Source = 'template' | 'student'

/** Fill an empty strategy from a shared template or from another student's strategy. */
export default function StrategyTemplateDialog({ open, student, students, groupName, currentUserId, isOwner, onClose, onApplied }: {
  open: boolean
  student: Student
  students: Student[]
  groupName: (student: Student) => string
  currentUserId: string
  isOwner: boolean
  onClose: () => void
  onApplied: (result: StrategyTemplateApplyResult) => void | Promise<void>
}) {
  const pendingRef = useRef(false)
  const [source, setSource] = useState<Source>('template')
  const [templates, setTemplates] = useState<StrategyTemplateRead[] | null>(null)
  const [templateId, setTemplateId] = useState('')
  const [sourceStudentId, setSourceStudentId] = useState('')
  const [confirmDelete, setConfirmDelete] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setTemplates(null); setError(''); setConfirmDelete('')
    strategiesApi.listTemplates(controller.signal)
      .then(items => { setTemplates(items); setTemplateId(current => items.some(item => item.id === current) ? current : items[0]?.id ?? '') })
      .catch(reason => { if (!controller.signal.aborted) { setTemplates([]); setError(templateErrorMessage(reason, 'Не удалось загрузить шаблоны')) } })
    return () => controller.abort()
  }, [open])

  const candidates = students.filter(item => item.id !== student.id && !item.archivedAt).sort((a, b) => a.name.localeCompare(b.name, 'ru-RU'))
  const close = () => { if (pendingRef.current) return; onClose() }
  const choice: StrategyTemplateSource | null = source === 'template' ? templateId ? { template_id: templateId } : null : sourceStudentId ? { source_student_id: sourceStudentId } : null

  const apply = async () => {
    if (!choice || pendingRef.current) return
    pendingRef.current = true; setBusy(true); setError('')
    try {
      const result = await strategiesApi.applyTemplate(student.id, choice)
      pendingRef.current = false
      await onApplied(result)
    } catch (reason) {
      setError(templateErrorMessage(reason, 'Не удалось заполнить стратегию. Попробуйте ещё раз'))
    } finally { pendingRef.current = false; setBusy(false) }
  }

  const remove = async (template: StrategyTemplateRead) => {
    if (confirmDelete !== template.id) { setConfirmDelete(template.id); return }
    if (pendingRef.current) return
    pendingRef.current = true; setBusy(true); setError('')
    try {
      await strategiesApi.deleteTemplate(template.id)
      setTemplates(current => (current ?? []).filter(item => item.id !== template.id))
      setTemplateId(current => current === template.id ? '' : current)
    } catch (reason) {
      setError(templateErrorMessage(reason, 'Не удалось удалить шаблон'))
    } finally { pendingRef.current = false; setBusy(false); setConfirmDelete('') }
  }

  return <Dialog open={open} title="Стратегия из шаблона" description="Задачи появятся со статусом «Не начато». Заполнить можно, пока в стратегии нет задач" onClose={close} wide dismissible={!busy}>
    <div className="strategy-template">
      <div className="tabs" role="tablist" aria-label="Откуда взять стратегию">
        <button role="tab" aria-selected={source === 'template'} className={source === 'template' ? 'selected' : ''} onClick={() => setSource('template')}>Шаблоны</button>
        <button role="tab" aria-selected={source === 'student'} className={source === 'student' ? 'selected' : ''} onClick={() => setSource('student')}>Скопировать у ученика</button>
      </div>
      {source === 'template' && (templates === null
        ? <p className="account-state" role="status"><span className="account-spinner"/>Загружаем шаблоны…</p>
        : templates.length === 0
          ? <p className="strategy-template-empty">Шаблонов пока нет. Откройте стратегию любого ученика и нажмите «Сохранить как шаблон»</p>
          : <div className="strategy-template-list" role="radiogroup" aria-label="Шаблоны стратегий">{templates.map(template => {
            const removable = isOwner || template.author_user_id === currentUserId
            return <div key={template.id} className={`strategy-template-item ${templateId === template.id ? 'selected' : ''}`}>
              <label><input type="radio" name="strategy-template" value={template.id} checked={templateId === template.id} disabled={busy} onChange={() => setTemplateId(template.id)}/>
                <span><strong>{template.name}</strong><small>{taskCount(template.task_count)} · {template.author_user_id === currentUserId ? 'ваш' : template.author_name} · {dateLabel(template.created_at.slice(0, 10))}</small></span></label>
              {removable && <button type="button" className={confirmDelete === template.id ? 'btn danger' : 'btn secondary strategy-template-delete'} disabled={busy} aria-label={confirmDelete === template.id ? `Подтвердить удаление шаблона: ${template.name}` : `Удалить шаблон: ${template.name}`} title="Удалить шаблон" onClick={() => void remove(template)}>{confirmDelete === template.id ? 'Удалить' : <Trash size={17}/>}</button>}
            </div>
          })}</div>)}
      {source === 'student' && <div className="strategy-template-copy"><Field label="Ученик, у которого скопировать стратегию">
        <Select value={sourceStudentId} disabled={busy} onChange={event => setSourceStudentId(event.target.value)}>
          <option value="">Выберите ученика</option>
          {candidates.map(item => <option key={item.id} value={item.id}>{item.name} · {groupName(item)}</option>)}
        </Select></Field>
        <small>Скопируются разделы и задачи с описаниями и приоритетами — без статусов, проверок и истории</small>
      </div>}
      {error && <div className="knowledge-alert error" role="alert"><WarningCircle size={18}/><span>{error}</span></div>}
      <div className="dialog-actions"><button className="btn secondary" disabled={busy} onClick={close}>Отмена</button><button className="btn primary" disabled={busy || !choice} onClick={() => void apply()}>{busy ? <><span className="account-spinner"/>Заполняем…</> : 'Заполнить стратегию'}</button></div>
    </div>
  </Dialog>
}

/** Save the current strategy outline as a template shared with every curator. */
export function SaveTemplateDialog({ open, strategyId, defaultName, onClose, onSaved }: {
  open: boolean
  strategyId: string
  defaultName: string
  onClose: () => void
  onSaved: (template: StrategyTemplateRead) => void
}) {
  const [name, setName] = useState(defaultName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (open) { setName(defaultName); setError('') } }, [open, defaultName])
  const save = async () => {
    if (!name.trim() || busy) return
    setBusy(true); setError('')
    try { onSaved(await strategiesApi.saveTemplate(strategyId, name.trim())) } catch (reason) { setError(templateErrorMessage(reason, 'Не удалось сохранить шаблон')) } finally { setBusy(false) }
  }
  return <Dialog open={open} title="Сохранить как шаблон" description="Шаблон увидят все кураторы. Сохранятся разделы и задачи с описаниями и приоритетами — без статусов и профиля ученика" onClose={() => { if (!busy) onClose() }} dismissible={!busy}>
    <form className="form" onSubmit={event => { event.preventDefault(); void save() }}>
      <Field label="Название шаблона"><input autoFocus required maxLength={255} disabled={busy} value={name} onChange={event => setName(event.target.value)} placeholder="Например, Продуктовый дизайнер · Junior"/></Field>
      {error && <div className="knowledge-alert error" role="alert"><WarningCircle size={18}/><span>{error}</span></div>}
      <div className="dialog-actions"><button type="button" className="btn secondary" disabled={busy} onClick={onClose}>Отмена</button><button type="submit" className="btn primary" disabled={busy || !name.trim()}>{busy ? <><span className="account-spinner"/>Сохраняем…</> : 'Сохранить шаблон'}</button></div>
    </form>
  </Dialog>
}
