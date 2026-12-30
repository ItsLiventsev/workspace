import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AppModuleId } from '@shared/types'
import { Icon } from './Icon'

interface TitleBarModule {
  id: AppModuleId
  label: string
  icon: string
}

interface TitleBarProps {
  unread: number
  modules: TitleBarModule[]
  activeModule: AppModuleId | null
  onSelectModule: (id: AppModuleId) => void
  onOpenSettings: () => void
  onOpenNotifications: () => void
}

/**
 * Верхняя панель окна: меню приложения (быстрый переход по видимым модулям,
 * настройки, уведомления, свернуть, выход) и колокольчик центра уведомлений.
 * Системные кнопки Windows рисует titleBarOverlay справа.
 */
export function TitleBar({
  unread,
  modules,
  activeModule,
  onSelectModule,
  onOpenSettings,
  onOpenNotifications
}: TitleBarProps): ReactNode {
  const [menuOpen, setMenuOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onPointer = (event: MouseEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <div className="menu-wrap" ref={wrapRef}>
          <button
            type="button"
            className="titlebar-btn"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Меню приложения"
            title="Меню"
            onClick={() => setMenuOpen((value) => !value)}
          >
            <Icon name="menu" size={17} />
          </button>

          {menuOpen && (
            <div className="app-menu" role="menu">
              <div className="app-menu-caption">Модули</div>
              {modules.map((module) => (
                <button
                  key={module.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={activeModule === module.id}
                  className={`app-menu-item ${activeModule === module.id ? 'is-current' : ''}`}
                  onClick={() => {
                    setMenuOpen(false)
                    onSelectModule(module.id)
                  }}
                >
                  <img className="app-menu-icon" src={module.icon} alt="" draggable={false} />
                  <span className="app-menu-label">{module.label}</span>
                  {activeModule === module.id && <span className="menu-current-dot" />}
                </button>
              ))}
              <div className="menu-sep" role="separator" />

              <button
                type="button"
                role="menuitem"
                className="app-menu-item"
                onClick={() => {
                  setMenuOpen(false)
                  onOpenSettings()
                }}
              >
                <Icon name="settings" size={16} />
                <span className="app-menu-label">Настройки…</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="app-menu-item"
                onClick={() => {
                  setMenuOpen(false)
                  onOpenNotifications()
                }}
              >
                <Icon name="bell" size={16} />
                <span className="app-menu-label">Центр уведомлений</span>
                {unread > 0 && <span className="menu-badge">{unread > 99 ? '99+' : unread}</span>}
              </button>
              <div className="menu-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="app-menu-item"
                onClick={() => {
                  setMenuOpen(false)
                  window.its.app.minimize()
                }}
              >
                <Icon name="minimize" size={16} />
                <span className="app-menu-label">Свернуть окно</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="app-menu-item"
                onClick={() => {
                  setMenuOpen(false)
                  window.its.app.quit()
                }}
              >
                <Icon name="power" size={16} />
                <span className="app-menu-label">Выход</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="titlebar-btn"
          onClick={onOpenNotifications}
          title="Центр уведомлений"
          aria-label={unread > 0 ? `Уведомления, непрочитанных: ${unread}` : 'Уведомления'}
        >
          <Icon name="bell" size={17} />
          {unread > 0 && (
            <span className="titlebar-badge">{unread > 99 ? '99+' : unread}</span>
          )}
        </button>
      </div>
      <div className="titlebar-drag" />
    </header>
  )
}
