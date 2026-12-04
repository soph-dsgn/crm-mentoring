import { useState } from 'react'
import { Dialog } from './Dialogs'
import type { Group, Student } from './types'

const longDate = (value: string) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : ''

/** Text a curator can paste into the group chat when the group graduates. */
function graduationText(group: Group, students: Student[]) {
  const reached = students.filter(student => student.stageKnown !== false && student.stage === 'search').length
  const portfolio = students.filter(student => student.portfolioReadyOn).length
  const offers = students.filter(student => student.offerOn)
  const period = [longDate(group.startsAt), longDate(group.endsAt)].filter(Boolean).join(' — ')
  return [
    `Группа «${group.name}» завершила обучение${period ? ` (${period})` : ''} 🎓`,
    `Учеников: ${students.length}. Дошли до откликов: ${reached}. Портфолио готово: ${portfolio}. Офферы: ${offers.length}.`,
    offers.length ? `Поздравляем с оффером: ${offers.map(student => student.name).join(', ')} 🎉` : '',
    'Спасибо всем за работу — дальше только вперёд!',
  ].filter(Boolean).join('\n')
}

export default function GroupGraduation({ open, group, students, onClose }: { open: boolean; group: Group; students: Student[]; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const text = graduationText(group, students)
  const close = () => { setCopied(false); onClose() }
  const copy = () => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined) }
  return <Dialog open={open} title={`Выпуск группы «${group.name}»`} description="Итоги, которыми можно поделиться с группой" onClose={close}>
    <pre className="graduation-text">{text}</pre>
    <div className="dialog-actions">
      <button type="button" className="btn secondary" onClick={close}>Закрыть</button>
      <button type="button" className="btn primary" onClick={copy}>{copied ? 'Скопировано ✓' : 'Скопировать текст'}</button>
    </div>
  </Dialog>
}
