import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/http'
import { ownerRequestsApi, type OwnerRequestInput, type OwnerRequestRead, type OwnerRequestStatus } from '../api/ownerRequests'

export const OWNER_REQUEST_STATUS: Record<OwnerRequestStatus, string> = {
  new: 'Новая',
  in_progress: 'В работе',
  done: 'Готово',
  declined: 'Отклонена',
  canceled: 'Отменена',
}

export function ownerRequestErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Не удалось выполнить действие'
  switch (error.code) {
    case 'connection_error': return 'Не удалось подключиться к серверу'
    case 'not_found': return 'Задача больше недоступна'
    case 'forbidden':
    case 'owner_only': return 'Этот статус меняет только Аня'
    case 'version_conflict': return 'Задачу уже изменили в другой сессии. Мы загрузили актуальную версию — повторите действие'
    case 'request_locked': return 'Аня уже взяла задачу в работу — изменения добавьте комментарием'
    case 'invalid_request_transition': return 'Это действие уже недоступно. Мы загрузили актуальное состояние'
    case 'request_comment_required': return 'Напишите, почему задача отклонена'
    case 'invalid_student': return 'Ученик не найден'
    case 'invalid_group': return 'Группа не найдена'
    default: return error.message || 'Не удалось выполнить действие'
  }
}

/** Free-form tasks for Anya: loaded once per session and kept in sync after each mutation. */
export function useOwnerRequests(userId: string) {
  const [items, setItems] = useState<OwnerRequestRead[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<unknown>(null)

  // A list fetched before a local change must not overwrite it.
  const mutations = useRef(0)
  const load = useCallback(async (signal?: AbortSignal) => {
    const startedAt = mutations.current
    try {
      const next = await ownerRequestsApi.listAll(signal)
      if (startedAt === mutations.current) setItems(next)
      setStatus('ready'); setError(null)
    } catch (reason) {
      if (signal?.aborted) return
      setError(reason); setStatus('error')
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')
    void load(controller.signal)
    return () => controller.abort()
  }, [load, userId])

  const put = (item: OwnerRequestRead) => { mutations.current++; setItems(current => current.some(entry => entry.id === item.id) ? current.map(entry => entry.id === item.id ? item : entry) : [item, ...current]) }

  // A stale version means someone else changed the task: refresh before surfacing the error.
  const guarded = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
    try { return await action() } catch (reason) {
      if (reason instanceof ApiError && ['version_conflict', 'invalid_request_transition', 'request_locked', 'not_found'].includes(reason.code)) void load()
      throw reason
    }
  }, [load])

  const create = useCallback(async (payload: OwnerRequestInput) => { const item = await ownerRequestsApi.create(payload); put(item); return item }, [])
  const update = useCallback((item: OwnerRequestRead, payload: Partial<OwnerRequestInput>) => guarded(async () => { const next = await ownerRequestsApi.update(item.id, item.version, payload); put(next); return next }), [guarded])
  const transition = useCallback((item: OwnerRequestRead, next: OwnerRequestStatus, comment?: string) => guarded(async () => { const saved = await ownerRequestsApi.transition(item.id, item.version, next, comment); put(saved); return saved }), [guarded])

  return { items, status, error, load, create, update, transition }
}
