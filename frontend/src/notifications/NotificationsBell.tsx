import { useCallback, useEffect, useRef, useState } from 'react'
import { BellIcon as Bell, ChecksIcon as Checks } from '@phosphor-icons/react'
import { notificationsApi, type NotificationRead } from '../api/notifications'
import { OWNER_REQUEST_STATUS } from '../anya/useOwnerRequests'

const POLL_MS = 60_000
const APPROVAL_DECISION: Record<string, string> = { approved: 'согласовано', revision: 'нужны правки' }

/** One line that says what happened; the actor is named, gender-neutral. */
function notificationText(item: NotificationRead): string {
  const title = `«${item.title}»`
  const status = typeof item.details.to === 'string' ? item.details.to : ''
  switch (item.kind) {
    case 'approval_sent': return `${item.actor_name}: ${item.details.resubmitted ? 'повторно на согласование' : 'на согласование'} — ${title}`
    case 'approval_decided': return `${item.actor_name}: ${APPROVAL_DECISION[String(item.details.status)] ?? 'решение по согласованию'} — ${title}`
    case 'homework_submitted': return `Сдано ДЗ ${title}`
    case 'owner_request_created': return `${item.actor_name}: новая задача — ${title}`
    case 'owner_request_status': return `${title}: ${(OWNER_REQUEST_STATUS as Record<string, string>)[status]?.toLowerCase() ?? 'статус изменён'}`
    case 'owner_request_comment': return `${item.actor_name}: комментарий к ${title}`
    case 'thanks': return `${item.actor_name} говорит спасибо 🙏 за ${title}`
    case 'student_taken': return `${item.actor_name}: ученик ${title} теперь в группе`
    default: return title
  }
}

function notificationNote(item: NotificationRead): string {
  const text = typeof item.details.comment === 'string' ? item.details.comment : typeof item.details.body === 'string' ? item.details.body : ''
  return text
}

function relativeTime(value: string, now = Date.now()): string {
  const at = new Date(/Z|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`).getTime()
  const minutes = Math.max(0, Math.round((now - at) / 60_000))
  if (minutes < 1) return 'только что'
  if (minutes < 60) return `${minutes} мин назад`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} ч назад`
  return new Date(at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

/** The bell: unread count polled while the tab is visible, the latest notifications on open. */
export default function NotificationsBell({ userId, onOpen }: { userId: string; onOpen: (item: NotificationRead) => void }) {
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const [items, setItems] = useState<NotificationRead[] | null>(null)
  const [error, setError] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  const refreshCount = useCallback(async () => {
    try { setUnread((await notificationsApi.unreadCount()).unread_count) } catch { /* the bell keeps the last known count */ }
  }, [])

  useEffect(() => {
    void refreshCount()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refreshCount() }, POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshCount() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [refreshCount, userId])

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setError(false)
    notificationsApi.list(controller.signal).then(page => { setItems(page.items); setUnread(page.unread_count) }, () => { if (!controller.signal.aborted) setError(true) })
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => { controller.abort(); document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])

  const choose = (item: NotificationRead) => {
    setOpen(false)
    if (!item.read_at) {
      setItems(current => current?.map(entry => entry.id === item.id ? { ...entry, read_at: new Date().toISOString() } : entry) ?? null)
      setUnread(count => Math.max(0, count - 1))
      void notificationsApi.markRead([item.id]).then(result => setUnread(result.unread_count), () => undefined)
    }
    onOpen(item)
  }
  const readAll = async () => {
    try {
      const result = await notificationsApi.markAllRead()
      setUnread(result.unread_count)
      setItems(current => current?.map(entry => entry.read_at ? entry : { ...entry, read_at: new Date().toISOString() }) ?? null)
    } catch { setError(true) }
  }

  return <div className="notifications" ref={root}>
    <button className="toolbar-icon notifications-trigger" aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? `Уведомления, непрочитанных: ${unread}` : 'Уведомления'} title="Уведомления" onClick={() => setOpen(value => !value)}>
      <Bell size={17} weight={unread ? 'fill' : 'regular'}/>
      {unread > 0 && <i className="notifications-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</i>}
    </button>
    {open && <div className="notifications-panel" role="dialog" aria-label="Уведомления">
      <div className="notifications-head"><strong>Уведомления</strong>{unread > 0 && <button type="button" onClick={() => void readAll()}><Checks size={15}/> Прочитать все</button>}</div>
      {error && <p className="notifications-empty" role="alert">Не удалось загрузить уведомления</p>}
      {!error && items === null && <p className="notifications-empty">Загружаем…</p>}
      {!error && items?.length === 0 && <p className="notifications-empty">Пока тихо. Здесь появятся ответы Ани, сданные ДЗ и задачи от кураторов</p>}
      {!error && items && items.length > 0 && <ul>{items.map(item => {
        const note = notificationNote(item)
        return <li key={item.id}><button type="button" className={item.read_at ? '' : 'unread'} onClick={() => choose(item)}>
          <span className="notifications-text">{notificationText(item)}</span>
          {note && <span className="notifications-note">{note}</span>}
          <small>{item.student_name ? `${item.student_name} · ` : ''}{relativeTime(item.created_at)}</small>
        </button></li>
      })}</ul>}
    </div>}
  </div>
}
