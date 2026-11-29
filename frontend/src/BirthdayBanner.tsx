import { useState } from 'react'
import { XIcon as X } from '@phosphor-icons/react'
import type { Student } from './types'

const todayKey = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function birthdayToday(student: Student, today = todayKey()): boolean {
  return Boolean(student.birthDate && !student.archivedAt && student.birthDate.slice(5, 10) === today.slice(5, 10))
}

const storageKey = (day: string) => `kuratorskaya-birthdays-dismissed-${day}`

export default function BirthdayBanner({ students, onOpen }: { students: Student[]; onOpen: (id: string) => void }) {
  const day = todayKey()
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(storageKey(day)) === '1' } catch { return false }
  })
  const celebrating = students.filter(student => birthdayToday(student, day))
  if (dismissed || !celebrating.length) return null
  const dismiss = () => {
    setDismissed(true)
    try { localStorage.setItem(storageKey(day), '1') } catch { /* the banner simply returns after reload */ }
  }
  return <section className="birthday-banner" role="status">
    <span className="birthday-confetti" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={index}/>)}</span>
    <span className="birthday-emoji" aria-hidden="true">🎂</span>
    <div>
      <strong>Сегодня день рождения!</strong>
      <p>{celebrating.map((student, index) => <span key={student.id}>{index > 0 && ', '}<button onClick={() => onOpen(student.id)}>{student.name}</button></span>)} — не забудьте поздравить 🎉</p>
    </div>
    <button className="icon-btn birthday-close" aria-label="Скрыть до завтра" onClick={dismiss}><X size={18}/></button>
  </section>
}
