import { Fragment, type ReactNode } from 'react'
import type { AppModuleId, GoogleStatus } from '@shared/types'
import { MODULE_GROUPS, MODULE_MAP } from '../lib/modules'
import { Icon } from './Icon'

export type NavId = AppModuleId

interface SidebarProps {
  active: AppModuleId | null
  onSelect: (id: AppModuleId) => void
  visible: Record<AppModuleId, boolean>
  status: GoogleStatus | null
  connecting: boolean
  onConnect: () => void
  onDisconnect: () => void
  onOpenSettings: () => void
}

export function Sidebar({
  active,
  onSelect,
  visible,
  status,
  connecting,
  onConnect,
  onDisconnect,
  onOpenSettings
}: SidebarProps): ReactNode {
  const renderItem = (id: AppModuleId): ReactNode => {
    const meta = MODULE_MAP[id]
    return (
      <button
        type="button"
        key={id}
        className={`nav-item ${active === id ? 'is-active' : ''}`}
        onClick={() => onSelect(id)}
        aria-current={active === id ? 'page' : undefined}
      >
        <span className="nav-icon">
          <img className="nav-icon-img" src={meta.icon} alt="" draggable={false} />
        </span>
        <span className="nav-label">{meta.label}</span>
        {id === 'notes' && <span className="nav-badge">позже</span>}
      </button>
    )
  }

  return (
    <aside className="sidebar">
      <div className="brand" aria-label="itsworkspace">
        <span className="brand-its">its</span>
        <span className="brand-name">workspace</span>
      </div>
      <div className="sidebar-caption">Рабочее окно</div>

      <nav className="nav" aria-label="Модули">
        {MODULE_GROUPS.map((group) => {
          const ids = group.ids.filter((id) => visible[id])
          if (!ids.length) return null
          return (
            <Fragment key={group.title ?? 'top'}>
              {group.title && <div className="nav-group">{group.title}</div>}
              {ids.map((id) => renderItem(id))}
            </Fragment>
          )
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="google-card">
          <span className={`google-dot ${status?.connected ? 'is-on' : ''}`} />
          <div className="google-info">
            <div className="google-email">
              {status?.connected ? status.email || 'Google подключён' : 'Google Календарь'}
            </div>
            <div className="google-sub">
              {status?.connected
                ? 'синхронизируется'
                : status?.configured
                  ? 'вход не выполнен'
                  : 'нужны OAuth-данные'}
            </div>
          </div>
          {status?.connected ? (
            <button
              type="button"
              className="icon-btn"
              title="Отключить Google"
              aria-label="Отключить Google"
              onClick={onDisconnect}
            >
              <Icon name="close" size={16} />
            </button>
          ) : (
            <button type="button" className="btn btn--sm" onClick={onConnect} disabled={connecting}>
              {connecting ? '…' : 'Войти'}
            </button>
          )}
        </div>

        <button type="button" className="nav-item" onClick={onOpenSettings}>
          <span className="nav-icon">
            <Icon name="settings" />
          </span>
          <span className="nav-label">Настройки</span>
        </button>
      </div>
    </aside>
  )
}
