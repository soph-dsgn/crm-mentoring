import { useState } from 'react'
import { motion } from 'framer-motion'
import type { Group, Student } from './types'
import { useCalmMotion } from './motion'

// The query lives here, not in App: typing re-renders only this panel instead of the whole workspace.
export default function SearchPanel({ students, groups, onStudent, onGroup, onClose }: {
  students: Student[]
  groups: Group[]
  onStudent: (id: string) => void
  onGroup: (id: string) => void
  onClose: () => void
}) {
  const calm = useCalmMotion()
  const [term, setTerm] = useState('')
  const query = term.trim().toLocaleLowerCase('ru-RU')
  const foundStudents = query ? students.filter(item => item.name.toLocaleLowerCase('ru-RU').includes(query)).slice(0, 5) : []
  const foundGroups = query ? groups.filter(item => item.name.toLocaleLowerCase('ru-RU').includes(query)).slice(0, 4) : []
  const groupName = (id: string) => groups.find(group => group.id === id)?.name || 'Группа не найдена'
  return <motion.div key="search" className="toolbar-search-panel" {...calm.popover}>
    <input autoFocus aria-label="Поиск группы или ученика" placeholder="Группа или ученик" value={term} onChange={event => setTerm(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') onClose() }}/>
    {query && <div className="toolbar-search-results">
      {foundStudents.map(student => <button key={student.id} onClick={() => { onStudent(student.id); onClose() }}><strong>{student.name}</strong><small>{groupName(student.groupId)} · ученик</small></button>)}
      {foundGroups.map(group => <button key={group.id} onClick={() => { onGroup(group.id); onClose() }}><strong>{group.name}</strong><small>Группа</small></button>)}
      {!foundStudents.length && !foundGroups.length && <p>Ничего не найдено</p>}
    </div>}
  </motion.div>
}
