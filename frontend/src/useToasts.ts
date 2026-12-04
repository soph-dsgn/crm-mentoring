import { useCallback, useRef, useState } from 'react'

export type ToastInput = {
  title: string
  description?: string
  tone?: 'success' | 'error'
  /** Reverses the action with the existing inverse operation (archive ↔ restore). */
  undo?: () => Promise<unknown>
  undoError?: (error: unknown) => string
}
export type Toast = ToastInput & { id: number }

const MAX_TOASTS = 3
export const DURATION_MS = 5000
export const UNDO_DURATION_MS = 8000

/** Short result messages in one place: «Сохранено», «Задача в архиве · Отменить». */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)
  const dismiss = useCallback((id: number) => setToasts(items => items.filter(item => item.id !== id)), [])
  const show = useCallback((toast: ToastInput) => {
    const id = ++nextId.current
    setToasts(items => [...items, { ...toast, id }].slice(-MAX_TOASTS))
    return id
  }, [])
  return { toasts, show, dismiss }
}
