import { studentFilesApi, type StudentFileRead } from '../api/studentFiles'

export type PreviewKind = 'pdf' | 'docx' | 'image' | 'text' | 'none'

const extension = (filename: string) => filename.toLowerCase().split('.').pop() ?? ''

/** What the built-in viewer can show; everything else gets «Предпросмотр недоступен» and «Скачать». */
export function previewKind(file: Pick<StudentFileRead, 'filename' | 'content_type'>): PreviewKind {
  const ext = extension(file.filename)
  if (ext === 'pdf') return 'pdf'
  if (ext === 'docx') return 'docx'
  if (['png', 'jpg', 'jpeg'].includes(ext)) return 'image'
  if (ext === 'txt') return 'text'
  return 'none'
}

const MIME: Record<Exclude<PreviewKind, 'none'>, (ext: string) => string> = {
  pdf: () => 'application/pdf',
  docx: () => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  image: ext => ext === 'png' ? 'image/png' : 'image/jpeg',
  text: () => 'text/plain;charset=utf-8',
}

// One download per file per session: the content is addressed by its SHA-256, so a reopened file is instant.
const blobs = new Map<string, Promise<Blob>>()

export function loadFileBlob(file: StudentFileRead): Promise<Blob> {
  const key = file.sha256 || file.id
  let pending = blobs.get(key)
  if (!pending) {
    pending = fetch(studentFilesApi.contentUrl(file.id), { credentials: 'same-origin' }).then(async response => {
      if (!response.ok) throw new Error(response.status === 404 ? 'not_found' : 'download_failed')
      const kind = previewKind(file)
      const data = await response.blob()
      // The server sends attachment bytes; give the blob a precise type so a new tab can show it.
      return kind === 'none' ? data : new Blob([data], { type: MIME[kind](extension(file.filename)) })
    })
    pending.catch(() => blobs.delete(key))
    blobs.set(key, pending)
  }
  return pending
}

export function fileSizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`
}

// pdf.js is heavy: it loads only when the first PDF is opened, its worker in a separate chunk.
let pdfjs: Promise<typeof import('pdfjs-dist')> | null = null
export function loadPdfjs() {
  pdfjs ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([module, worker]) => {
    module.GlobalWorkerOptions.workerSrc = worker.default
    return module
  })
  return pdfjs
}

export async function openPdf(blob: Blob) {
  const pdf = await loadPdfjs()
  // No scripting, no XFA, no remote fonts: the document is only drawn.
  return pdf.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), enableXfa: false, disableFontFace: false, stopAtErrors: false })
}

const thumbnails = new Map<string, Promise<string>>()
const THUMB_LIMIT = 4 * 1024 * 1024

/** First page (or the picture itself) as a small data URL, rendered once per session. */
export function fileThumbnail(file: StudentFileRead): Promise<string> | null {
  const kind = previewKind(file)
  if ((kind !== 'pdf' && kind !== 'image') || file.size_bytes > THUMB_LIMIT) return null
  const key = file.sha256 || file.id
  let pending = thumbnails.get(key)
  if (!pending) {
    pending = loadFileBlob(file).then(async blob => {
      const canvas = document.createElement('canvas')
      const size = 96
      if (kind === 'image') {
        const bitmap = await createImageBitmap(blob)
        const scale = size / Math.max(bitmap.width, bitmap.height)
        canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale)
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        bitmap.close()
      } else {
        const task = await openPdf(blob)
        try {
          const pdfDocument = await task.promise
          const page = await pdfDocument.getPage(1)
          const base = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({ scale: size / Math.max(base.width, base.height) })
          canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height)
          await page.render({ canvas, viewport }).promise
        } finally { void task.destroy() }
      }
      return canvas.toDataURL('image/png')
    })
    pending.catch(() => thumbnails.delete(key))
    thumbnails.set(key, pending)
  }
  return pending
}
