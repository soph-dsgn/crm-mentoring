import { useEffect, useRef, useState } from 'react'
import { DownloadSimpleIcon as Download, FileTextIcon as FileText, TrashIcon as Trash, UploadSimpleIcon as Upload } from '@phosphor-icons/react'
import Select from '../Select'
import { DeleteConfirmDialog } from '../Dialogs'
import { ApiError } from '../api/http'
import { studentFilesApi, type StudentFileKind, type StudentFileRead } from '../api/studentFiles'

const FILE_KIND: Record<StudentFileKind, string> = { resume: 'Резюме', portfolio: 'Портфолио', other: 'Другое' }
const FILE_ACCEPT = '.pdf,.doc,.docx,.odt,.rtf,.txt,.pptx,.png,.jpg,.jpeg'
const MAX_BYTES = 10 * 1024 * 1024

function fileSizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`
}

function studentFileErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Не удалось выполнить действие с файлом'
  switch (error.code) {
    case 'connection_error': return 'Не удалось подключиться к серверу'
    case 'payload_too_large': return 'Файл больше 10 МБ'
    case 'unsupported_file': return 'Подходят PDF, DOC, DOCX, ODT, RTF, TXT, PPTX, PNG и JPG'
    case 'file_content_mismatch': return 'Содержимое файла не совпадает с его расширением'
    case 'empty_file': return 'Файл пустой'
    case 'student_archived': return 'Профиль в архиве — сначала восстановите его'
    case 'file_limit_reached': return 'У ученика уже 30 файлов — удалите неактуальные'
    case 'forbidden': return 'У вас нет прав менять файлы этого ученика'
    case 'not_found': return 'Файл больше недоступен'
    default: return 'Не удалось выполнить действие с файлом'
  }
}

/** Resume, portfolio and other files of a student, stored on the server and visible to everyone who opens the profile. */
export default function StudentFilesPanel({ studentId, canManage, onDeleted }: { studentId: string; canManage: boolean; onDeleted?: (filename: string) => void }) {
  const [items, setItems] = useState<StudentFileRead[] | null>(null)
  const [kind, setKind] = useState<StudentFileKind>('resume')
  const [tag, setTag] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState<StudentFileRead | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    setItems(null); setError('')
    studentFilesApi.list(studentId, controller.signal).then(setItems, reason => { if (!controller.signal.aborted) { setItems([]); setError(studentFileErrorMessage(reason)) } })
    return () => controller.abort()
  }, [studentId])

  const upload = async (files: FileList | null) => {
    const chosen = [...(files ?? [])]
    if (!chosen.length || pending) return
    const tooBig = chosen.find(file => file.size > MAX_BYTES)
    if (tooBig) { setError(`«${tooBig.name}» больше 10 МБ`); return }
    setPending(true); setError('')
    try {
      for (const file of chosen) {
        const saved = await studentFilesApi.upload(studentId, file, kind, tag.trim())
        setItems(current => [saved, ...(current ?? [])])
      }
      setTag('')
    } catch (reason) { setError(studentFileErrorMessage(reason)) } finally { setPending(false) }
  }

  return <section className="surface student-files-panel" aria-label="Файлы ученика">
    <div className="section-head"><div><div className="eyebrow">Документы</div><h2>Файлы</h2></div></div>
    <p className="student-files-hint">Резюме, портфолио и другие документы хранятся на сервере и видны всем, кто открывает профиль</p>
    {canManage && <div className="student-files-upload">
      <Select aria-label="Тип файла" value={kind} disabled={pending} onChange={event => setKind(event.target.value as StudentFileKind)}>{(Object.keys(FILE_KIND) as StudentFileKind[]).map(value => <option key={value} value={value}>{FILE_KIND[value]}</option>)}</Select>
      <input aria-label="Тег файла" placeholder="Тег, например «UX» или «EN»" maxLength={120} value={tag} disabled={pending} onChange={event => setTag(event.target.value)}/>
      <button className="btn dark" type="button" disabled={pending} onClick={() => input.current?.click()}><Upload size={16}/> {pending ? 'Загружаем…' : 'Загрузить файл'}</button>
      <input ref={input} hidden type="file" multiple accept={FILE_ACCEPT} aria-label="Выбрать файлы" onChange={event => { void upload(event.target.files); event.target.value = '' }}/>
      <small>PDF, DOC, DOCX, ODT, RTF, TXT, PPTX, PNG, JPG · до 10 МБ</small>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {items === null ? <p className="student-files-empty">Загружаем файлы…</p> : items.length ? <ul className="student-files-list">{items.map(item => <li key={item.id}>
      <FileText size={20}/>
      <span className="student-files-name"><a href={studentFilesApi.contentUrl(item.id)} download={item.filename}>{item.filename}</a><small>{FILE_KIND[item.kind]}{item.tag ? ` · ${item.tag}` : ''} · {fileSizeLabel(item.size_bytes)} · {item.uploaded_by_name} · {new Date(item.created_at).toLocaleDateString('ru-RU')}</small></span>
      <a className="icon-btn" href={studentFilesApi.contentUrl(item.id)} download={item.filename} aria-label={`Скачать ${item.filename}`} title="Скачать"><Download size={18}/></a>
      {canManage && <button className="icon-btn" type="button" aria-label={`Удалить файл ${item.filename}`} title="Удалить" onClick={() => setRemoving(item)}><Trash size={18}/></button>}
    </li>)}</ul> : <p className="student-files-empty">Файлов пока нет — здесь будут резюме, портфолио и другие материалы</p>}
    <DeleteConfirmDialog open={Boolean(removing)} title="Удалить файл?" description={`Файл «${removing?.filename ?? ''}» будет удалён без возможности восстановления`} confirmLabel="Удалить файл" getErrorMessage={studentFileErrorMessage} onConfirm={async () => { if (!removing) return; await studentFilesApi.remove(removing.id); setItems(current => (current ?? []).filter(item => item.id !== removing.id)); onDeleted?.(removing.filename) }} onClose={() => setRemoving(null)}/>
  </section>
}
