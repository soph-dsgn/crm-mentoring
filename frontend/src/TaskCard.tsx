import type { ReactNode } from 'react'
import { TASK_PRIORITY } from './data'
import { ArrowSquareOutIcon as ExternalLink } from '@phosphor-icons/react'
import TaskStatusSelect from './TaskStatusSelect'
import { hasTechnicalUntitledTitle } from './taskPresentation'
import { safeExternalUrl } from './safeExternalUrl'
import type { StrategyTask, StudyStatus } from './types'

type Props = {
  task: StrategyTask
  selected?: boolean
  onSelect?: () => void
  onOpen: () => void
  onStatus: (status: StudyStatus) => void
  statusDisabled?: boolean
  statusTitle?: string
  badge?: ReactNode
  /** Keep the checkbox column so cards without a checkbox stay aligned in a selectable list. */
  selectionSlot?: boolean
  actions?: ReactNode
  statusOptions?: StudyStatus[]
}

export default function TaskCard({ task, selected, onSelect, onOpen, onStatus, statusDisabled = false, statusTitle, badge, actions, statusOptions, selectionSlot = false }: Props) {
  const hideTitle = hasTechnicalUntitledTitle(task)
  const values=[task.url,...task.materials].filter(Boolean)
  const links=values.map(safeExternalUrl).filter((value):value is string=>Boolean(value))
    .filter((value,index,items)=>items.indexOf(value)===index)
  const notes=values.filter(value=>!safeExternalUrl(value))
  const openLabel = hideTitle ? 'Открыть задачу без названия' : `Открыть задачу: ${task.title}`

  return <article className={`task-card ${hideTitle ? 'task-card-technical' : ''} ${onSelect || selectionSlot ? '' : 'task-card-no-check'}`}>
    {!onSelect && selectionSlot && <span className="task-card-check" aria-hidden="true"/>}
    {onSelect && <label className="task-card-check">
      <input type="checkbox" checked={Boolean(selected)} onChange={onSelect} aria-label={hideTitle ? 'Выбрать задачу для ДЗ' : `Выбрать для ДЗ: ${task.title}`}/>
    </label>}
    <div className="task-card-content">
      <button className="task-card-open" onClick={onOpen} aria-label={openLabel}>
        {!hideTitle && <strong>{task.studyStatus === 'done' && <svg className="task-done-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>}{task.title}</strong>}
        {task.description && <span className="task-card-description">{task.description}</span>}
        {hideTitle && !task.description && <span className="task-card-untitled-action">Открыть задачу</span>}
      </button>
      {task.comments && <p className="task-card-comments"><span>Комментарий</span>{task.comments}</p>}
      {(links.length > 0 || notes.length > 0) && <div className="task-card-materials">
        {links.map((url, index) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">
          {index === 0 ? 'Открыть материал' : `Материал ${index + 1}`} <ExternalLink size={14} weight="regular"/>
        </a>)}
        {notes.map((note, index) => <span key={`${note}-${index}`}>{note}</span>)}
      </div>}
    </div>
    <div className="task-card-status">{task.priority ? <small className={`task-priority priority-${task.priority}`}>{TASK_PRIORITY[task.priority]}</small> : null}{badge}<TaskStatusSelect value={task.studyStatus} onChange={onStatus} ariaLabel={hideTitle ? 'Статус задачи без названия' : `Статус задачи: ${task.title}`} disabled={statusDisabled} title={statusTitle} options={statusOptions}/></div>
    {actions && <div className="task-card-actions">{actions}</div>}
  </article>
}
