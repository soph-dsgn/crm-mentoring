import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { DownloadSimpleIcon as Download, FileTextIcon as FileText, TrashIcon as Trash, UploadSimpleIcon as Upload } from '@phosphor-icons/react'
import Select from '../Select'
import { DeleteConfirmDialog } from '../Dialogs'
import { ApiError } from '../api/http'
import { studentFilesApi, type StudentFileKind, type StudentFileRead } from '../api/studentFiles'
import { fileSizeLabel, fileThumbnail } from './filePreview'

const FileViewer = lazy(() => import('./FileViewer'))

// First page or picture, rendered once per session when the row scrolls into view.
function FileThumb({ file }: { file: StudentFileRead }) {
  const holder = useRef<HTMLSpanElement>(null)
  const [src, setSrc] = useState('')
  useEffect(() => {
    const element = holder.current
    if (!element) return
    let cancelled = false
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      fileThumbnail(file)?.then(value => { if (!cancelled) setSrc(value) }).catch(() => undefined)
    })
    observer.observe(element)
    return () => { cancelled = true; observer.disconnect() }
  }, [file])
  return <span ref={holder} className="student-files-thumb" aria-hidden="true">{src ? <img src={src} alt=""/> : <FileText size={20}/>}</span>
}

const FILE_KIND: Record<StudentFileKind, string> = { resume: 'Резюме', portfolio: 'Портфолио', other: 'Другое' }
const FILE_ACCEPT = '.pdf,.doc,.docx,.odt,.rtf,.txt,.pptx,.png,.jpg,.jpeg'
const MAX_BYTES = 10 * 1024 * 1024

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
  const [viewing, setViewing] = useState<number | null>(null)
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
    setPending(true); setError('')
    // One bad file must not cost the rest of the batch.
    const failed: string[] = []
    for (const file of chosen) {
      if (file.size > MAX_BYTES) { failed.push(`«${file.name}»: больше 10 МБ`); continue }
      try {
        const saved = await studentFilesApi.upload(studentId, file, kind, tag.trim())
        setItems(current => [saved, ...(current ?? [])])
      } catch (reason) { failed.push(`«${file.name}»: ${studentFileErrorMessage(reason)}`) }
    }
    if (failed.length) setError(`Не загружено — ${failed.join('; ')}`)
    else setTag('')
    setPending(false)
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
      <FileThumb file={item}/>
      <span className="student-files-name"><button type="button" className="text-link" title="Открыть просмотр" onClick={() => setViewing(items.indexOf(item))}>{item.filename}</button><small>{FILE_KIND[item.kind]}{item.tag ? ` · ${item.tag}` : ''} · {fileSizeLabel(item.size_bytes)} · {item.uploaded_by_name} · {new Date(item.created_at).toLocaleDateString('ru-RU')}</small></span>
      <a className="icon-btn" href={studentFilesApi.contentUrl(item.id)} download={item.filename} aria-label={`Скачать ${item.filename}`} title="Скачать"><Download size={18}/></a>
      {canManage && <button className="icon-btn" type="button" aria-label={`Удалить файл ${item.filename}`} title="Удалить" onClick={() => setRemoving(item)}><Trash size={18}/></button>}
    </li>)}</ul> : <p className="student-files-empty">Файлов пока нет — здесь будут резюме, портфолио и другие материалы</p>}
    <DeleteConfirmDialog open={Boolean(removing)} title="Удалить файл?" description={`Файл «${removing?.filename ?? ''}» будет удалён без возможности восстановления`} confirmLabel="Удалить файл" getErrorMessage={studentFileErrorMessage} onConfirm={async () => { if (!removing) return; await studentFilesApi.remove(removing.id); setItems(current => (current ?? []).filter(item => item.id !== removing.id)); setViewing(null); onDeleted?.(removing.filename) }} onClose={() => setRemoving(null)}/>
    {viewing !== null && items?.[viewing] && <Suspense fallback={null}><FileViewer files={items} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)}/></Suspense>}
  </section>
}
