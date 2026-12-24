import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowsInIcon as Collapse, ArrowsOutIcon as Expand, CaretLeftIcon as Prev, CaretRightIcon as Next, DownloadSimpleIcon as Download, ArrowSquareOutIcon as NewTab, MagnifyingGlassIcon as Find, XIcon as Close } from '@phosphor-icons/react'
import mammoth from 'mammoth'
import { studentFilesApi, type StudentFileRead } from '../api/studentFiles'
import { cleanHtml } from '../knowledge'
import { fileSizeLabel, loadFileBlob, previewKind } from './filePreview'
import PdfView from './PdfView'
import { effectiveScale, MAX_SCALE, MIN_SCALE, stepZoom, type Zoom } from './zoom'

const FILE_KIND: Record<StudentFileRead['kind'], string> = { resume: 'Резюме', portfolio: 'Портфолио', other: 'Другое' }
const FIT: Zoom = { mode: 'width', scale: 1 }

function Fallback({ file, title, text }: { file: StudentFileRead; title: string; text: string }) {
  return <div className="file-viewer-fallback" role="status"><strong>{title}</strong><p>{text}</p>
    <a className="btn dark" href={studentFilesApi.contentUrl(file.id)} download={file.filename}><Download size={16}/> Скачать</a></div>
}

function ImageView({ blob, zoom, onZoom, onScale }: { blob: Blob; zoom: Zoom; onZoom: (zoom: Zoom) => void; onScale: (scale: number) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState('')
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null)
  useEffect(() => { const next = URL.createObjectURL(blob); setUrl(next); return () => URL.revokeObjectURL(next) }, [blob])
  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setArea({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  // «По размеру» shrinks a large picture to fit but never blows a small one up.
  const scale = natural && area.width ? zoom.mode === 'custom' ? zoom.scale : Math.min(1, effectiveScale({ mode: 'page', scale: 1 }, natural, { width: area.width - 32, height: area.height - 32 })) : 1
  useEffect(() => { if (natural && area.width) onScale(scale) }, [scale, natural, area.width, onScale])
  useEffect(() => { if (zoom.mode !== 'custom') setOffset({ x: 0, y: 0 }) }, [zoom.mode])
  // Wheel zooms a picture without Ctrl: there is nothing to scroll inside it.
  useEffect(() => {
    const element = box.current
    if (!element) return
    const onWheel = (event: WheelEvent) => { event.preventDefault(); onZoom(stepZoom(scale, event.deltaY < 0 ? 1 : -1)) }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [scale, onZoom])
  const down = (event: ReactPointerEvent) => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, from: offset } }
  const move = (event: ReactPointerEvent) => { const start = drag.current; if (start) setOffset({ x: start.from.x + event.clientX - start.x, y: start.from.y + event.clientY - start.y }) }
  return <div ref={box} className="image-view" onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
    onDoubleClick={() => onZoom(zoom.mode === 'custom' && Math.abs(zoom.scale - 1) < 0.01 ? FIT : { mode: 'custom', scale: 1 })}>
    {url && <img src={url} alt="" draggable={false} onLoad={event => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
      style={natural ? { width: natural.width, height: natural.height, transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` } : { opacity: 0 }}/>}
  </div>
}

function DocxView({ blob, scale, onError }: { blob: Blob; scale: number; onError: () => void }) {
  const [html, setHtml] = useState<string | null>(null)
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let cancelled = false
    // DOCX becomes HTML in the browser and always passes the sanitizer; pictures stay data URIs.
    blob.arrayBuffer().then(buffer => mammoth.convertToHtml({ arrayBuffer: buffer })).then(result => { if (!cancelled) setHtml(cleanHtml(result.value)) }).catch(() => { if (!cancelled) onError() })
    return () => { cancelled = true }
  }, [blob, onError])
  useEffect(() => {
    sheet.current?.querySelectorAll('a[href]').forEach(link => { link.setAttribute('target', '_blank'); link.setAttribute('rel', 'noopener noreferrer') })
  }, [html])
  if (html === null) return <div className="file-viewer-skeleton" role="status" aria-label="Загружаем документ"><span/><span/><span/></div>
  return <div className="docx-view"><div ref={sheet} className="docx-sheet" style={{ zoom: scale }} dangerouslySetInnerHTML={{ __html: html || '<p>Документ пустой</p>' }}/></div>
}

function TextView({ blob, scale }: { blob: Blob; scale: number }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => { let cancelled = false; void blob.text().then(value => { if (!cancelled) setText(value) }); return () => { cancelled = true } }, [blob])
  if (text === null) return <div className="file-viewer-skeleton" role="status" aria-label="Загружаем текст"><span/><span/></div>
  return <div className="text-view"><pre style={{ fontSize: `${14 * scale}px` }}>{text}</pre></div>
}

/** Side panel that shows a student's file without leaving the profile; ← → move between files. */
export default function FileViewer({ files, index, onIndex, onClose }: { files: StudentFileRead[]; index: number; onIndex: (index: number) => void; onClose: () => void }) {
  const file = files[index]
  const kind = previewKind(file)
  const panel = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  // Loaded content is tied to its file: after ← → the previous file's bytes never reach the new view.
  const [loaded, setLoaded] = useState<{ id: string; blob: Blob | null; failed: boolean }>({ id: '', blob: null, failed: false })
  const blob = loaded.id === file.id ? loaded.blob : null
  const failed = loaded.id === file.id && loaded.failed
  const [zoom, setZoom] = useState<Zoom>(FIT)
  const [shown, setShown] = useState(1)
  const [searchOpen, setSearchOpen] = useState(false)
  const fileId = file.id
  const fail = useCallback(() => setLoaded({ id: fileId, blob: null, failed: true }), [fileId])
  const zoomable = kind !== 'none' && !failed

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    return () => previous?.focus?.()
  }, [])
  useEffect(() => {
    let cancelled = false
    setZoom(FIT); setShown(1); setSearchOpen(false)
    if (kind !== 'none') loadFileBlob(file).then(value => { if (!cancelled) setLoaded({ id: file.id, blob: value, failed: false }) }, () => { if (!cancelled) setLoaded({ id: file.id, blob: null, failed: true }) })
    return () => { cancelled = true }
  }, [file, kind])

  const move = useCallback((delta: number) => { if (files.length > 1) onIndex((index + delta + files.length) % files.length) }, [files.length, index, onIndex])
  const base = kind === 'pdf' || kind === 'image' ? shown : zoom.mode === 'custom' ? zoom.scale : 1
  const zoomBy = useCallback((direction: 1 | -1) => setZoom(stepZoom(base, direction)), [base])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'))
      if (document.querySelector('[data-dialog-root]')) return
      if (event.key === 'Escape' && !typing) { event.preventDefault(); onClose() }
      else if ((event.ctrlKey || event.metaKey) && event.code === 'KeyF' && kind === 'pdf') { event.preventDefault(); setSearchOpen(true) }
      else if ((event.ctrlKey || event.metaKey) && (event.key === '+' || event.key === '=')) { event.preventDefault(); zoomBy(1) }
      else if ((event.ctrlKey || event.metaKey) && event.key === '-') { event.preventDefault(); zoomBy(-1) }
      else if ((event.ctrlKey || event.metaKey) && event.key === '0') { event.preventDefault(); setZoom(FIT) }
      else if (!typing && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) { event.preventDefault(); move(event.key === 'ArrowLeft' ? -1 : 1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [kind, move, onClose, zoomBy])
  // Ctrl + wheel zooms documents; plain wheel keeps scrolling them.
  useEffect(() => {
    const element = body.current
    if (!element) return
    const onWheel = (event: WheelEvent) => { if (event.ctrlKey || event.metaKey) { event.preventDefault(); zoomBy(event.deltaY < 0 ? 1 : -1) } }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [zoomBy])

  const openInTab = () => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener')
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  const flowScale = zoom.mode === 'custom' ? zoom.scale : 1
  const uploaded = new Date(file.created_at.endsWith('Z') || file.created_at.includes('+') ? file.created_at : `${file.created_at}Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })

  let content
  if (kind === 'none') content = <Fallback file={file} title="Предпросмотр недоступен" text="Этот формат можно открыть только после скачивания. В CRM показываются PDF, DOCX, TXT, PNG и JPG"/>
  else if (failed) content = <Fallback file={file} title="Не удалось открыть файл" text="Возможно, файл повреждён. Скачайте его и откройте на компьютере"/>
  else if (!blob) content = <div className="file-viewer-skeleton" role="status" aria-label="Загружаем файл"><span/><span/><span/></div>
  else if (kind === 'pdf') content = <PdfView key={file.id} blob={blob} zoom={zoom} onScale={setShown} search={{ open: searchOpen, close: () => setSearchOpen(false) }} onError={fail}/>
  else if (kind === 'image') content = <ImageView key={file.id} blob={blob} zoom={zoom} onZoom={setZoom} onScale={setShown}/>
  else if (kind === 'docx') content = <DocxView key={file.id} blob={blob} scale={flowScale} onError={fail}/>
  else content = <TextView key={file.id} blob={blob} scale={flowScale}/>
  const percent = Math.round((kind === 'pdf' || kind === 'image' ? shown : flowScale) * 100)

  return <aside ref={panel} tabIndex={-1} className={`file-viewer${expanded ? ' expanded' : ''}`} role="dialog" aria-label={`Просмотр файла ${file.filename}`}>
    <header className="file-viewer-head">
      <div className="file-viewer-nav">
        <button type="button" className="icon-btn" aria-label="Предыдущий файл" title="Предыдущий файл · ←" disabled={files.length < 2} onClick={() => move(-1)}><Prev size={18}/></button>
        <span aria-live="polite">{index + 1} из {files.length}</span>
        <button type="button" className="icon-btn" aria-label="Следующий файл" title="Следующий файл · →" disabled={files.length < 2} onClick={() => move(1)}><Next size={18}/></button>
      </div>
      <div className="file-viewer-title"><strong title={file.filename}>{file.filename}</strong>
        <small>{FILE_KIND[file.kind]}{file.tag ? ` · ${file.tag}` : ''} · {fileSizeLabel(file.size_bytes)} · {file.uploaded_by_name}, {uploaded}</small></div>
      <div className="file-viewer-actions">
        {kind === 'pdf' && !failed && <button type="button" className="icon-btn" aria-label="Найти в документе" title="Найти · Ctrl+F" onClick={() => setSearchOpen(true)}><Find size={18}/></button>}
        <a className="icon-btn" href={studentFilesApi.contentUrl(file.id)} download={file.filename} aria-label="Скачать" title="Скачать"><Download size={18}/></a>
        {kind !== 'none' && <button type="button" className="icon-btn" aria-label="Открыть в новой вкладке" title="Открыть в новой вкладке" disabled={!blob} onClick={openInTab}><NewTab size={18}/></button>}
        <button type="button" className="icon-btn file-viewer-expand" aria-label={expanded ? 'Свернуть в панель' : 'Развернуть на весь экран'} title={expanded ? 'Свернуть' : 'На весь экран'} onClick={() => setExpanded(value => !value)}>{expanded ? <Collapse size={18}/> : <Expand size={18}/>}</button>
        <button type="button" className="icon-btn" aria-label="Закрыть просмотр" title="Закрыть · Esc" onClick={onClose}><Close size={18}/></button>
      </div>
      {zoomable && <div className="file-viewer-zoom" role="group" aria-label="Масштаб">
        <button type="button" aria-label="Уменьшить" disabled={percent <= MIN_SCALE * 100} onClick={() => zoomBy(-1)}>−</button>
        <span>{percent} %</span>
        <button type="button" aria-label="Увеличить" disabled={percent >= MAX_SCALE * 100} onClick={() => zoomBy(1)}>+</button>
        <button type="button" aria-pressed={zoom.mode === 'width'} onClick={() => setZoom(FIT)}>{kind === 'image' ? 'По размеру' : 'По ширине'}</button>
        {kind === 'pdf' && <button type="button" aria-pressed={zoom.mode === 'page'} onClick={() => setZoom({ mode: 'page', scale: 1 })}>По странице</button>}
        <button type="button" aria-pressed={zoom.mode === 'custom' && Math.abs(zoom.scale - 1) < 0.01} onClick={() => setZoom({ mode: 'custom', scale: 1 })}>100 %</button>
      </div>}
    </header>
    <div ref={body} className={`file-viewer-body kind-${kind}`}>{content}</div>
  </aside>
}
