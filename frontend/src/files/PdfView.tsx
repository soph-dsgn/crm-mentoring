import { useEffect, useMemo, useRef, useState } from 'react'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { loadPdfjs, openPdf } from './filePreview'
import type { Zoom } from './zoom'
import { effectiveScale } from './zoom'

type Size = { width: number; height: number }
const GAP = 16
const PADDING = 24

// The page under the top third of the viewport counts as the current one.
function pageAt(offsets: number[], position: number) {
  let index = 0
  while (index + 1 < offsets.length && offsets[index + 1] <= position) index++
  return index
}

function PdfPage({ page, size, scale, active, query, current }: { page: PDFPageProxy; size: Size; scale: number; active: boolean; query: string; current: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState(0)

  useEffect(() => {
    const element = canvas.current
    const layer = text.current
    if (!active || !element || !layer) return
    let cancelled = false
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const viewport = page.getViewport({ scale })
    element.width = Math.floor(viewport.width * ratio)
    element.height = Math.floor(viewport.height * ratio)
    const task = page.render({ canvas: element, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] })
    let textLayer: { cancel: () => void } | null = null
    task.promise.then(async () => {
      if (cancelled) return
      const { TextLayer } = await loadPdfjs()
      if (cancelled) return
      layer.replaceChildren()
      const created = new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport })
      textLayer = created
      await created.render()
      if (!cancelled) setDrawn(value => value + 1)
    }).catch(() => undefined)
    return () => {
      cancelled = true
      task.cancel()
      textLayer?.cancel()
      layer.replaceChildren()
      // Off-screen pages give their pixels back.
      element.width = 0; element.height = 0
    }
  }, [page, scale, active])

  // Matches are highlighted per text span; a phrase split across spans still finds its page.
  useEffect(() => {
    const layer = text.current
    if (!layer) return
    const needle = query.trim().toLocaleLowerCase('ru-RU')
    let first: Element | null = null
    for (const span of layer.querySelectorAll('span')) {
      const hit = Boolean(needle) && (span.textContent ?? '').toLocaleLowerCase('ru-RU').includes(needle)
      span.classList.toggle('highlight', hit)
      span.classList.toggle('selected', false)
      if (hit && !first) first = span
    }
    if (current && first) { first.classList.add('selected'); first.scrollIntoView({ block: 'center' }) }
  }, [query, current, drawn])

  const width = size.width * scale
  const height = size.height * scale
  return <div className="pdf-page" data-page={page.pageNumber} style={{ width, height, ['--total-scale-factor' as string]: scale, ['--scale-round-x' as string]: '1px', ['--scale-round-y' as string]: '1px' }}>
    {active ? <><canvas ref={canvas} style={{ width, height }} aria-hidden="true"/><div ref={text} className="textLayer"/></> : <div ref={text} className="pdf-page-placeholder"/>}
  </div>
}

export default function PdfView({ blob, zoom, onScale, search, onError }: {
  blob: Blob
  zoom: Zoom
  onScale: (scale: number) => void
  search: { open: boolean; close: () => void }
  onError: () => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [pages, setPages] = useState<{ page: PDFPageProxy; size: Size }[]>([])
  const [box, setBox] = useState<Size>({ width: 0, height: 0 })
  const [visible, setVisible] = useState<Set<number>>(new Set([0]))
  const [currentPage, setCurrentPage] = useState(0)
  const [pageInput, setPageInput] = useState('')
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<number[]>([])
  const [matchIndex, setMatchIndex] = useState(0)
  const texts = useRef(new Map<number, string>())

  useEffect(() => {
    let cancelled = false
    let opened: { destroy: () => Promise<void> } | null = null
    openPdf(blob).then(async task => {
      opened = task
      if (cancelled) { void task.destroy(); return }
      const document = await task.promise
      const loaded = await Promise.all(Array.from({ length: document.numPages }, (_, index) => document.getPage(index + 1)))
      if (cancelled) return
      setPdf(document)
      setPages(loaded.map(page => { const viewport = page.getViewport({ scale: 1 }); return { page, size: { width: viewport.width, height: viewport.height } } }))
    }).catch(() => { if (!cancelled) onError() })
    return () => { cancelled = true; void opened?.destroy() }
  }, [blob, onError])

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setBox({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const first = pages[0]?.size
  const scale = first && box.width ? effectiveScale(zoom, first, { width: box.width - PADDING * 2, height: box.height - PADDING * 2 }) : 1
  useEffect(() => { if (first && box.width) onScale(scale) }, [scale, first, box.width, onScale])
  const offsets = useMemo(() => { let top = PADDING; return pages.map(({ size }) => { const at = top; top += size.height * scale + GAP; return at }) }, [pages, scale])

  // Only pages in view and one screen ahead hold a canvas.
  useEffect(() => {
    const root = scroller.current
    if (!root || !pages.length) return
    const observer = new IntersectionObserver(entries => {
      setVisible(current => {
        const next = new Set(current)
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.page) - 1
          if (entry.isIntersecting) next.add(index); else next.delete(index)
        }
        return next
      })
    }, { root, rootMargin: '100% 0px' })
    root.querySelectorAll('.pdf-page').forEach(node => observer.observe(node))
    return () => observer.disconnect()
  }, [pages, scale])

  const goTo = (index: number) => {
    const target = Math.max(0, Math.min(pages.length - 1, index))
    scroller.current?.scrollTo({ top: offsets[target] - PADDING })
  }

  // Search reads each page's text once and remembers it for the session of this document.
  useEffect(() => {
    const needle = query.trim().toLocaleLowerCase('ru-RU')
    if (!pdf || !needle) { setMatches([]); return }
    let cancelled = false
    void Promise.all(pages.map(async ({ page }, index) => {
      let value = texts.current.get(index)
      if (value === undefined) {
        const content = await page.getTextContent()
        value = content.items.map(item => 'str' in item ? item.str : '').join(' ').toLocaleLowerCase('ru-RU')
        texts.current.set(index, value)
      }
      return value.includes(needle) ? index : -1
    })).then(found => {
      if (cancelled) return
      const hits = found.filter(index => index >= 0)
      setMatches(hits); setMatchIndex(0)
      if (hits.length) goTo(hits[0])
    })
    return () => { cancelled = true }
    // goTo depends on layout only; re-running on scroll would jump back.
  }, [pdf, pages, query]) // eslint-disable-line react-hooks/exhaustive-deps

  const step = (delta: number) => {
    if (!matches.length) return
    const next = (matchIndex + delta + matches.length) % matches.length
    setMatchIndex(next); goTo(matches[next])
  }

  if (!pages.length) return <div className="file-viewer-skeleton pdf-skeleton" role="status" aria-label="Загружаем PDF"><span/><span/><span/></div>
  const activeMatch = matches[matchIndex]
  return <div className="pdf-view">
    <div className="pdf-toolbar">
      <label className="pdf-page-jump">Страница
        <input inputMode="numeric" aria-label="Номер страницы" value={pageInput || String(currentPage + 1)} onFocus={event => { setPageInput(String(currentPage + 1)); event.currentTarget.select() }}
          onChange={event => setPageInput(event.target.value.replace(/\D/g, ''))}
          onBlur={() => setPageInput('')}
          onKeyDown={event => { if (event.key === 'Enter') { goTo(Number(pageInput) - 1); setPageInput(''); event.currentTarget.blur() } }}/>
        из {pages.length}
      </label>
      {search.open && <div className="pdf-search" role="search">
        <input autoFocus type="search" aria-label="Поиск по документу" placeholder="Найти в документе" value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1) } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setQuery(''); search.close() } }}/>
        <span className="pdf-search-count" aria-live="polite">{query.trim() ? matches.length ? `${matchIndex + 1} из ${matches.length} стр.` : 'Не найдено' : ''}</span>
        <button type="button" className="icon-btn" aria-label="Предыдущее совпадение" disabled={!matches.length} onClick={() => step(-1)}>↑</button>
        <button type="button" className="icon-btn" aria-label="Следующее совпадение" disabled={!matches.length} onClick={() => step(1)}>↓</button>
      </div>}
    </div>
    <div ref={scroller} className="pdf-scroll" tabIndex={0} aria-label="Страницы документа" onScroll={event => setCurrentPage(pageAt(offsets, event.currentTarget.scrollTop + event.currentTarget.clientHeight / 3))}>
      {pages.map(({ page, size }, index) => <PdfPage key={index} page={page} size={size} scale={scale} active={visible.has(index)} query={query} current={index === activeMatch}/>)}
    </div>
  </div>
}
