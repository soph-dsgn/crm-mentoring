import { useState } from 'react'
import type { StrategyTask as Task } from './types'

const LIMIT = 3

/** «Фокус дня»: up to three tasks pinned for today; tomorrow starts with an empty list. */
export default function FocusOfDay({ tasks, pinned, person, onTask, onSave }: {
  tasks: Task[]
  pinned: string[]
  person: (studentId: string) => string
  onTask: (id: string) => void
  onSave: (taskIds: string[]) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  const chosen = pinned.map(id => tasks.find(task => task.id === id)).filter((task): task is Task => Boolean(task))
  const allDone = chosen.length > 0 && chosen.every(task => task.studyStatus === 'done')
  const candidates = tasks.filter(task => task.studyStatus !== 'done' || pinned.includes(task.id))
    .sort((a, b) => Number(b.studyStatus === 'in_progress') - Number(a.studyStatus === 'in_progress')).slice(0, 40)
  const toggle = (id: string) => setDraft(current => current.includes(id) ? current.filter(item => item !== id) : current.length < LIMIT ? [...current, id] : current)
  const save = async () => {
    setPending(true)
    try { await onSave(draft); setEditing(false) } catch { /* the toast in App explains the failure */ } finally { setPending(false) }
  }

  return <section className="overview-panel focus-of-day" aria-labelledby="focus-of-day-title">
    <div className="overview-panel-head">
      <div><h2 id="focus-of-day-title">Фокус дня{allDone ? ' · выполнен ✨' : ''}</h2><p>{chosen.length ? 'Главное на сегодня — остальное подождёт' : 'Выберите до трёх задач, на которых стоит сосредоточиться сегодня'}</p></div>
      {!editing && <button onClick={() => { setDraft(chosen.map(task => task.id)); setEditing(true) }}>{chosen.length ? 'Изменить' : 'Выбрать'}</button>}
    </div>
    {!editing && chosen.length > 0 && <div className="overview-list">{chosen.map(task => <button key={task.id} className={task.studyStatus === 'done' ? 'focus-done' : ''} onClick={() => onTask(task.id)}>
      <span><strong>{task.studyStatus === 'done' ? '✓ ' : ''}{task.title}</strong><small>{person(task.studentId)}</small></span><span className="overview-row-action">Открыть</span>
    </button>)}</div>}
    {editing && <div className="focus-picker">
      {candidates.length ? <ul aria-label="Задачи для фокуса дня">{candidates.map(task => <li key={task.id}><label>
        <input type="checkbox" checked={draft.includes(task.id)} disabled={!draft.includes(task.id) && draft.length >= LIMIT} onChange={() => toggle(task.id)}/>
        <span><strong>{task.title}</strong><small>{person(task.studentId)}</small></span>
      </label></li>)}</ul> : <p className="muted">Открытых задач нет — можно выдохнуть</p>}
      <div className="focus-picker-actions"><span className="focus-count">{draft.length} из {LIMIT}</span><button type="button" className="btn secondary" disabled={pending} onClick={() => setEditing(false)}>Отмена</button><button type="button" className="btn primary" disabled={pending} onClick={() => void save()}>{pending ? 'Сохраняем…' : 'Сохранить'}</button></div>
    </div>}
  </section>
}
