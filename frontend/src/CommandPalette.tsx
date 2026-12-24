import { useEffect, useId, useState } from 'react'
import { motion } from 'framer-motion'
import type { OwnerRequestRead } from './api/ownerRequests'
import { OWNER_REQUEST_STATUS } from './anya/useOwnerRequests'
import { HOMEWORK_STATUS, STUDY_STATUS } from './data'
import { useCalmMotion } from './motion'
import { searchable } from './searchable'
import type { AppData } from './types'

export type PaletteCommand = { id: string; label: string; hint?: string; run: () => void }
type Item = { id: string; section: string; title: string; detail: string; run: () => void }

const PALETTE_LABEL = 'Поиск и команды'

// The query lives here, not in App: typing re-renders only the palette instead of the workspace.
export default function CommandPalette({ data, requests, commands, onStudent, onGroup, onTask, onHomework, onRequest, onClose }: {
  data: AppData
  requests: OwnerRequestRead[]
  commands: PaletteCommand[]
  onStudent: (id: string) => void
  onGroup: (id: string) => void
  onTask: (id: string) => void
  onHomework: (id: string) => void
  onRequest: (id: string) => void
  onClose: () => void
}) {
  const calm = useCalmMotion()
  const listId = useId()
  const [term, setTerm] = useState('')
  const [active, setActive] = useState(0)
  const query = searchable(term)
  const matches = (value: string) => searchable(value).includes(query)
  const studentName = (id: string | null) => data.students.find(student => student.id === id)?.name ?? ''
  const groupName = (id: string) => data.groups.find(group => group.id === id)?.name || 'Без группы'

  const items: Item[] = query ? [
    ...commands.filter(command => matches(command.label)).slice(0, 4).map(command => ({ id: `command-${command.id}`, section: 'Команды', title: command.label, detail: command.hint ?? '', run: command.run })),
    ...data.students.filter(student => !student.archivedAt && matches(student.name)).slice(0, 5).map(student => ({ id: `student-${student.id}`, section: 'Ученики', title: student.name, detail: `${groupName(student.groupId)} · ученик`, run: () => onStudent(student.id) })),
    ...data.groups.filter(group => group.status !== 'archived' && matches(group.name)).slice(0, 4).map(group => ({ id: `group-${group.id}`, section: 'Группы', title: group.name, detail: 'Группа', run: () => onGroup(group.id) })),
    ...data.tasks.filter(task => !task.archivedAt && matches(task.title)).slice(0, 6).map(task => ({ id: `task-${task.id}`, section: 'Задачи', title: task.title, detail: `${studentName(task.studentId)} · ${STUDY_STATUS[task.studyStatus]}`, run: () => onTask(task.id) })),
    ...data.homeworks.filter(homework => !homework.deletedAt && matches(homework.title)).slice(0, 4).map(homework => ({ id: `homework-${homework.id}`, section: 'Домашние задания', title: homework.title, detail: `${studentName(homework.studentId)} · ${HOMEWORK_STATUS[homework.status]}`, run: () => onHomework(homework.id) })),
    ...requests.filter(request => matches(request.title)).slice(0, 4).map(request => ({ id: `request-${request.id}`, section: 'Задачи Ани', title: request.title, detail: [OWNER_REQUEST_STATUS[request.status], studentName(request.student_id)].filter(Boolean).join(' · '), run: () => onRequest(request.id) })),
  ] : commands.map(command => ({ id: `command-${command.id}`, section: 'Команды', title: command.label, detail: command.hint ?? '', run: command.run }))
  const current = Math.min(active, Math.max(items.length - 1, 0))
  const run = (item: Item | undefined) => { if (!item) return; onClose(); item.run() }
  const optionId = (index: number) => `${listId}-option-${index}`
  useEffect(() => { document.getElementById(`${listId}-option-${current}`)?.scrollIntoView({ block: 'nearest' }) }, [listId, current])

  return <motion.div key="search" className="toolbar-search-panel command-palette" {...calm.popover}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose() }}>
    <input autoFocus role="combobox" aria-label={PALETTE_LABEL} aria-expanded={items.length > 0} aria-controls={listId} aria-autocomplete="list"
      aria-activedescendant={items.length ? optionId(current) : undefined} placeholder="Ученик, группа, задача или команда" value={term}
      onChange={event => { setTerm(event.target.value); setActive(0) }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); onClose() }
        else if (event.key === 'ArrowDown') { event.preventDefault(); setActive(Math.min(current + 1, items.length - 1)) }
        else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(Math.max(current - 1, 0)) }
        else if (event.key === 'Enter') { event.preventDefault(); run(items[current]) }
      }}/>
    <div className="toolbar-search-results" id={listId} role="listbox" aria-label="Результаты">
      {items.map((item, index) => <div key={item.id} id={optionId(index)} role="option" aria-selected={index === current} tabIndex={-1}
        className={index === current ? 'active' : ''} onMouseMove={() => { if (index !== current) setActive(index) }}
        onMouseDown={event => event.preventDefault()} onClick={() => run(item)}>
        {(index === 0 || items[index - 1].section !== item.section) && <span className="command-palette-section" aria-hidden="true">{item.section}</span>}
        <strong>{item.title}</strong>{item.detail && <small>{item.detail}</small>}
      </div>)}
      {query && !items.length && <p>Ничего не найдено</p>}
    </div>
    <p className="command-palette-hint" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> выбрать · <kbd>Enter</kbd> открыть · <kbd>Esc</kbd> закрыть</p>
  </motion.div>
}
