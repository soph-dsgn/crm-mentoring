import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { DURATION_MS, UNDO_DURATION_MS, type Toast, type ToastInput } from './useToasts'
import { CheckCircleIcon as CheckCircle, WarningCircleIcon as WarningCircle, XIcon as X } from '@phosphor-icons/react'

function ToastItem({ toast, onDismiss, onShow }: { toast: Toast; onDismiss: (id: number) => void; onShow: (toast: ToastInput) => void }) {
  const [paused, setPaused] = useState(false)
  const [undoing, setUndoing] = useState(false)
  useEffect(() => {
    if (paused || undoing) return
    const timer = window.setTimeout(() => onDismiss(toast.id), toast.undo ? UNDO_DURATION_MS : DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [paused, undoing, toast, onDismiss])
  const undo = async () => {
    if (!toast.undo || undoing) return
    setUndoing(true)
    try {
      await toast.undo()
      onDismiss(toast.id)
      onShow({ title: 'Отменено' })
    } catch (error) {
      onDismiss(toast.id)
      onShow({ title: 'Не удалось отменить', description: toast.undoError?.(error) ?? 'Попробуйте ещё раз', tone: 'error' })
    }
  }
  const error = toast.tone === 'error'
  return <div className={`toast ${error ? 'toast-error' : ''}`} role={error ? 'alert' : undefined}
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
    onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onDismiss(toast.id) } }}>
    {error ? <WarningCircle size={18} aria-hidden="true"/> : <CheckCircle size={18} aria-hidden="true"/>}
    <div className="toast-text"><strong>{toast.title}</strong>{toast.description && <span>{toast.description}</span>}</div>
    {toast.undo && <button type="button" className="toast-undo" disabled={undoing} onClick={() => void undo()}>{undoing ? 'Отменяем…' : 'Отменить'}</button>}
    <button type="button" className="toast-close" aria-label="Закрыть уведомление" onClick={() => onDismiss(toast.id)}><X size={14}/></button>
  </div>
}

// The region is always mounted so screen readers announce toasts added to it.
export function ToastRegion({ toasts, onDismiss, onShow }: { toasts: Toast[]; onDismiss: (id: number) => void; onShow: (toast: ToastInput) => void }) {
  return createPortal(<section className="toast-region" role="status" aria-label="Уведомления о действиях">
    {toasts.map(toast => <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} onShow={onShow}/>)}
  </section>, document.body)
}
