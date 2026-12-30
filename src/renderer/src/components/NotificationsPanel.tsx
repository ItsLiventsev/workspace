import { useEffect, type ReactNode } from 'react'
import type { NotificationKind, ServiceNotification } from '@shared/types'
import { formatNotificationTime } from '../lib/format'
import { Icon, type IconName } from './Icon'

const KIND_LABEL: Record<NotificationKind, string> = {
  calendar: 'Календарь',
  system: 'Система',
  mail: 'Почта',
  bitrix: 'Битрикс'
}

const KIND_ICON: Record<NotificationKind, IconName> = {
  calendar: 'calendar',
  system: 'settings',
  mail: 'mail',
  bitrix: 'briefcase'
}

interface NotificationsPanelProps {
  items: ServiceNotification[]
  onClose: () => void
  onMarkAllRead: () => void
  onClear: () => void
}

export function NotificationsPanel({
  items,
  onClose,
  onMarkAllRead,
  onClear
}: NotificationsPanelProps): ReactNode {
  const unread = items.filter((item) => !item.read).length

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <aside className="notif-panel" role="dialog" aria-modal="true" aria-labelledby="notif-title">
        <div className="notif-head">
          <div>
            <div className="eyebrow">Сервисные</div>
            <h2 id="notif-title">Уведомления</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <Icon name="close" />
          </button>
        </div>

        <div className="notif-actions">
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={onMarkAllRead}
            disabled={unread === 0}
          >
            Прочитать все
          </button>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={onClear}
            disabled={items.length === 0}
          >
            Очистить
          </button>
        </div>

        <div className="notif-list">
          {items.length === 0 ? (
            <div className="notif-empty">
              <span className="notif-empty-icon">
                <Icon name="bell" size={22} />
              </span>
              <p>
                Пока тихо. Здесь появятся напоминания о событиях календаря и сервисные сообщения —
                например, если синхронизация не удалась.
              </p>
            </div>
          ) : (
            items.map((item) => (
              <article
                key={item.id}
                className={`notif-item ${item.read ? '' : 'is-unread'} level-${item.level}`}
              >
                <span className={`notif-kind kind-${item.kind}`} aria-hidden="true">
                  <Icon name={KIND_ICON[item.kind]} size={16} />
                </span>
                <div className="notif-body">
                  <div className="notif-top">
                    <span className="notif-kind-label">{KIND_LABEL[item.kind]}</span>
                    <time className="notif-time">{formatNotificationTime(item.createdAt)}</time>
                  </div>
                  <h3 className="notif-title">{item.title}</h3>
                  <p className="notif-text">{item.body}</p>
                </div>
              </article>
            ))
          )}
        </div>
      </aside>
    </div>
  )
}
