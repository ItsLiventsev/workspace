import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  DEFAULT_MODULE_VISIBILITY,
  type AccentName,
  type AppModuleId,
  type GoogleStatus,
  type NotificationInput,
  type ServiceNotification,
  type Settings,
  type ThemeSetting
} from '@shared/types'
import { CalendarPane } from './components/CalendarPane'
import { NotesPane } from './components/NotesPane'
import { NotificationsPanel } from './components/NotificationsPanel'
import { SettingsModal } from './components/SettingsModal'
import { Sidebar } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { WebPane } from './components/WebPane'
import { errorMessage } from './lib/format'
import { isWebModule, MODULES } from './lib/modules'
import { applyAppearance } from './lib/theme'

function parseTheme(value: string | null): ThemeSetting | null {
  return value === 'light' || value === 'dark' || value === 'system' ? value : null
}

export default function App(): ReactNode {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [status, setStatus] = useState<GoogleStatus | null>(null)
  const [active, setActive] = useState<AppModuleId>('calendar')
  const [settingsOpen, setSettingsOpen] = useState(
    () => new URLSearchParams(window.location.search).get('panel') === 'settings'
  )
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifications, setNotifications] = useState<ServiceNotification[]>([])
  const [connecting, setConnecting] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [appearancePreview, setAppearancePreview] = useState<{
    theme: ThemeSetting
    accent: AccentName
  } | null>(null)

  const queryTheme = useMemo(
    () => parseTheme(new URLSearchParams(window.location.search).get('theme')),
    []
  )
  const queryAccent = useMemo<AccentName | null>(() => {
    const value = new URLSearchParams(window.location.search).get('accent')
    return value && ['steel', 'olive', 'plum', 'ochre', 'violet', 'green', 'clay'].includes(value)
      ? (value as AccentName)
      : null
  }, [])

  const notify = useCallback((message: string): void => {
    setToast(message)
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current))
    }, 5000)
  }, [])

  const pushNotification = useCallback((input: NotificationInput): void => {
    void window.its.notifications
      .push(input)
      .then(setNotifications)
      .catch(() => undefined)
  }, [])

  const refreshStatus = useCallback(async (): Promise<void> => {
    try {
      setStatus(await window.its.google.status())
    } catch (err) {
      notify(errorMessage(err))
    }
  }, [notify])

  useEffect(() => {
    window.its.notifications.onChanged((items) => setNotifications(items))
    window.its.app.onNavigate((module) => {
      setActive(module)
      setNotifOpen(false)
    })
    void window.its.notifications.list().then(setNotifications).catch(() => undefined)
    void (async () => {
      try {
        setSettings(await window.its.getSettings())
      } catch (err) {
        notify(errorMessage(err))
      }
      await refreshStatus()
    })()
  }, [notify, refreshStatus])

  // Выбранные тема и акцент: предпросмотр из настроек важнее сохранённых, а параметр
  // запуска ?theme= нужен для smoke-снимков и проверок.
  const themeChoice: ThemeSetting = appearancePreview?.theme ?? queryTheme ?? settings?.theme ?? 'light'
  const accentChoice: AccentName =
    appearancePreview?.accent ?? queryAccent ?? settings?.accent ?? 'steel'

  useEffect(() => {
    const apply = (): void => {
      const effective = applyAppearance(themeChoice, accentChoice)
      window.its.app.setTitleBarOverlay(effective === 'dark')
    }
    apply()
    if (themeChoice !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => apply()
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [themeChoice, accentChoice])

  const visible = settings?.moduleVisibility
  const visibleModules = useMemo(
    () => MODULES.filter((module) => !visible || visible[module.id]),
    [visible]
  )

  // Если текущий модуль скрыт в настройках, показываем первый доступный.
  const effectiveActive: AppModuleId | null =
    visible && !visible[active] ? (visibleModules[0]?.id ?? null) : active

  const handleConnect = async (): Promise<void> => {
    if (!status?.configured) {
      setSettingsOpen(true)
      return
    }
    setConnecting(true)
    try {
      const next = await window.its.google.connect()
      setStatus(next)
      notify('Google Календарь подключён')
      pushNotification({
        kind: 'system',
        level: 'success',
        title: 'Google Календарь подключён',
        body: next.email
          ? `Аккаунт ${next.email}. События загрузятся автоматически.`
          : 'Доступ к календарю получен.'
      })
    } catch (err) {
      const message = errorMessage(err)
      notify(message)
      pushNotification({
        kind: 'system',
        level: 'error',
        title: 'Не удалось войти в Google',
        body: message,
        dedupeKey: 'google-connect-error'
      })
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async (): Promise<void> => {
    try {
      setStatus(await window.its.google.disconnect())
      notify('Google отключён — токен удалён')
      pushNotification({
        kind: 'system',
        level: 'info',
        title: 'Google отключён',
        body: 'Токен удалён с этого компьютера.'
      })
    } catch (err) {
      notify(errorMessage(err))
    }
  }

  const handleSaveSettings = async (next: Settings): Promise<void> => {
    const trimmedBitrix = next.bitrixUrl.trim()
    const normalized: Settings = {
      ...next,
      bitrixUrl: trimmedBitrix
        ? /^https?:\/\//i.test(trimmedBitrix)
          ? trimmedBitrix
          : `https://${trimmedBitrix}`
        : ''
    }
    const saved = await window.its.saveSettings(normalized)
    setSettings(saved)
    setAppearancePreview(null)
    await refreshStatus()
    setSettingsOpen(false)
    notify('Настройки сохранены')
  }

  const handleCloseSettings = useCallback((): void => {
    setAppearancePreview(null)
    setSettingsOpen(false)
  }, [])

  const handleSelectModule = useCallback((id: AppModuleId): void => {
    setActive(id)
    setNotifOpen(false)
  }, [])

  const handleMarkAllRead = (): void => {
    void window.its.notifications.markAllRead().then(setNotifications).catch(() => undefined)
  }

  const handleClearNotifications = (): void => {
    void window.its.notifications.clear().then(setNotifications).catch(() => undefined)
  }

  const unread = notifications.filter((item) => !item.read).length
  const webActive = isWebModule(effectiveActive) ? effectiveActive : null

  return (
    <div className="app">
      <TitleBar
        unread={unread}
        modules={visibleModules}
        activeModule={effectiveActive}
        onSelectModule={handleSelectModule}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenNotifications={() => setNotifOpen(true)}
      />

      <div className="app-body">
        <Sidebar
          active={effectiveActive}
          onSelect={handleSelectModule}
          visible={visible ?? DEFAULT_MODULE_VISIBILITY}
          status={status}
          connecting={connecting}
          onConnect={() => void handleConnect()}
          onDisconnect={() => void handleDisconnect()}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <main className="main">
          {effectiveActive === 'calendar' && (
            <CalendarPane
              hidden={false}
              status={status}
              connecting={connecting}
              onOpenSettings={() => setSettingsOpen(true)}
              onConnect={() => void handleConnect()}
              onNotify={notify}
            />
          )}
          {effectiveActive === 'notes' && <NotesPane />}
          {webActive && (
            <WebPane
              key={webActive}
              id={webActive}
              bitrixUrl={settings?.bitrixUrl ?? ''}
              suspended={settingsOpen || notifOpen}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}
          {!effectiveActive && (
            <div className="pane">
              <div className="notes-card">
                <h2>Все модули скрыты</h2>
                <p>
                  Включите нужные модули на вкладке «Модули» в настройках — они сразу появятся в
                  боковой панели и в меню приложения.
                </p>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setSettingsOpen(true)}
                >
                  Открыть настройки
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {settingsOpen && settings && (
        <SettingsModal
          settings={settings}
          status={status}
          connecting={connecting}
          onClose={handleCloseSettings}
          onSave={handleSaveSettings}
          onDisconnect={handleDisconnect}
          onConnect={() => void handleConnect()}
          onPreviewAppearance={(theme, accent) => setAppearancePreview({ theme, accent })}
        />
      )}

      {notifOpen && (
        <NotificationsPanel
          items={notifications}
          onClose={() => setNotifOpen(false)}
          onMarkAllRead={handleMarkAllRead}
          onClear={handleClearNotifications}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
