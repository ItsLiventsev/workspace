import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  DEFAULT_MODULE_VISIBILITY,
  REMINDER_MINUTES,
  type AccentName,
  type AppModuleId,
  type GoogleStatus,
  type Settings,
  type ThemeSetting
} from '@shared/types'
import { errorMessage } from '../lib/format'
import { MODULE_MAP, MODULES } from '../lib/modules'
import { ACCENT_LIST, THEME_OPTIONS } from '../lib/theme'
import { Icon } from './Icon'

type SettingsTab = 'appearance' | 'modules' | 'google' | 'services' | 'notifications'

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'appearance', label: 'Оформление' },
  { id: 'modules', label: 'Модули' },
  { id: 'google', label: 'Google Календарь' },
  { id: 'services', label: 'Сервисы' },
  { id: 'notifications', label: 'Уведомления' }
]

const WEB_SERVICES: Array<{ id: AppModuleId; url: string }> = [
  { id: 'yandex', url: 'mail.yandex.ru' },
  { id: 'gmail', url: 'mail.google.com' },
  { id: 'owa', url: 'owa.mos.ru/owa' },
  { id: 'bitrix', url: '' },
  { id: 'telemost', url: 'telemost.yandex.ru' }
]

interface SettingsModalProps {
  settings: Settings
  status: GoogleStatus | null
  connecting: boolean
  onClose: () => void
  onSave: (settings: Settings) => Promise<void>
  onDisconnect: () => Promise<void>
  onConnect: () => void
  onPreviewAppearance: (theme: ThemeSetting, accent: AccentName) => void
}

export function SettingsModal({
  settings,
  status,
  connecting,
  onClose,
  onSave,
  onDisconnect,
  onConnect,
  onPreviewAppearance
}: SettingsModalProps): ReactNode {
  const [tab, setTab] = useState<SettingsTab>('appearance')
  const [clientId, setClientId] = useState(settings.googleClientId)
  const [clientSecret, setClientSecret] = useState(settings.googleClientSecret)
  const [bitrixUrl, setBitrixUrl] = useState(settings.bitrixUrl)
  const [notificationsEnabled, setNotificationsEnabled] = useState(settings.notificationsEnabled)
  const [reminderMinutes, setReminderMinutes] = useState(settings.reminderMinutes)
  const [theme, setTheme] = useState<ThemeSetting>(settings.theme)
  const [accent, setAccent] = useState<AccentName>(settings.accent)
  const [moduleVisibility, setModuleVisibility] = useState<Record<AppModuleId, boolean>>(() => ({
    ...DEFAULT_MODULE_VISIBILITY,
    ...settings.moduleVisibility
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const changeTheme = (next: ThemeSetting): void => {
    setTheme(next)
    onPreviewAppearance(next, accent)
  }

  const changeAccent = (next: AccentName): void => {
    setAccent(next)
    onPreviewAppearance(theme, next)
  }

  const toggleModule = (id: AppModuleId, checked: boolean): void => {
    setModuleVisibility((prev) => ({ ...prev, [id]: checked }))
  }

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await onSave({
        googleClientId: clientId,
        googleClientSecret: clientSecret,
        bitrixUrl,
        notificationsEnabled,
        reminderMinutes,
        theme,
        accent,
        moduleVisibility
      })
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  const handleDisconnect = async (): Promise<void> => {
    setError(null)
    setBusy(true)
    try {
      await onDisconnect()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const googleStatusText = status?.connected
    ? `Подключён: ${status.email || 'аккаунт Google'}`
    : status?.configured
      ? 'OAuth-данные готовы, вход не выполнен'
      : 'OAuth-данные не заполнены'

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div
        className="modal modal--settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="settings-head">
          <div>
            <div className="eyebrow">itsworkspace</div>
            <h2 id="settings-title">Настройки</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть" disabled={busy}>
            <Icon name="close" />
          </button>
        </div>

        <form className="settings-layout" onSubmit={handleSubmit}>
          <nav className="settings-tabs" role="tablist" aria-label="Разделы настроек">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`settings-tab ${tab === item.id ? 'is-active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="settings-content">
            {tab === 'appearance' && (
              <>
                <div className="settings-section">
                  <h3>Тема</h3>
                  <p>Светлая, тёмная или автоматически как в Windows.</p>
                  <div className="segmented" role="group" aria-label="Тема">
                    {THEME_OPTIONS.map((option) => (
                      <button
                        type="button"
                        key={option.id}
                        className={theme === option.id ? 'is-active' : ''}
                        onClick={() => changeTheme(option.id)}
                        aria-pressed={theme === option.id}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="settings-section">
                  <h3>Акцентный цвет</h3>
                  <p>
                    Кнопки, выбранные элементы и «its» в логотипе. Для тёмной темы используются более
                    светлые оттенки.
                  </p>
                  <div className="accent-grid">
                    {ACCENT_LIST.map((option) => (
                      <button
                        type="button"
                        key={option.id}
                        className={`accent-swatch ${accent === option.id ? 'is-active' : ''}`}
                        onClick={() => changeAccent(option.id)}
                        aria-pressed={accent === option.id}
                      >
                        <span className="accent-dot" style={{ background: option.sample }} />
                        <span>{option.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === 'modules' && (
              <div className="settings-section">
                <h3>Модули в меню</h3>
                <p>
                  Скрытые модули исчезают из боковой панели и меню приложения (кнопка слева вверху).
                  Настройки и центр уведомлений остаются на месте.
                </p>
                <div className="module-toggles">
                  {MODULES.map((module) => (
                    <label className="module-row" key={module.id}>
                      <img className="module-row-icon" src={module.icon} alt="" />
                      <span className="module-row-text">
                        <span className="module-row-label">{module.label}</span>
                        <span className="module-row-hint">{module.hint}</span>
                      </span>
                      <span className="switch">
                        <input
                          type="checkbox"
                          checked={moduleVisibility[module.id]}
                          onChange={(event) => toggleModule(module.id, event.target.checked)}
                          aria-label={`Показывать модуль «${module.label}»`}
                        />
                        <span className="switch-track" />
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {tab === 'google' && (
              <div className="settings-section">
                <h3>Google Календарь</h3>
                {status?.bundledClient ? (
                  <>
                    <p>
                      Вход через Google — одной кнопкой: OAuth-клиент уже встроен в приложение.
                      Разрешение запрашивается один раз в системном браузере, токен хранится
                      локально и зашифрован средствами Windows.
                    </p>
                    <div className="settings-row">
                      {status.connected ? (
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={handleDisconnect}
                          disabled={busy}
                        >
                          Отключить Google
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn--sm btn--primary"
                          onClick={onConnect}
                          disabled={connecting || busy}
                        >
                          {connecting ? 'Ожидаем вход в браузере…' : 'Войти через Google'}
                        </button>
                      )}
                      <span className="hint">{googleStatusText}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <p>
                      Создайте проект в Google Cloud Console, включите Google Calendar API и создайте
                      OAuth-клиент типа «Десктопное приложение». Client ID и Client Secret можно
                      вписать сюда один раз или вшить в приложение через{' '}
                      <code>resources/oauth.json</code> — тогда в интерфейсе останется только кнопка
                      «Войти через Google».
                    </p>
                    <div className="field">
                      <label htmlFor="google-client-id">Client ID</label>
                      <input
                        id="google-client-id"
                        value={clientId}
                        onChange={(event) => setClientId(event.target.value)}
                        placeholder="1234567890-xxxx.apps.googleusercontent.com"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="google-client-secret">Client Secret</label>
                      <input
                        id="google-client-secret"
                        type="password"
                        value={clientSecret}
                        onChange={(event) => setClientSecret(event.target.value)}
                        placeholder="GOCSPX-…"
                        autoComplete="new-password"
                      />
                    </div>
                    <div className="settings-row">
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() =>
                          void window.its.web.openExternal(
                            'https://console.cloud.google.com/apis/credentials'
                          )
                        }
                      >
                        <Icon name="external" size={15} />
                        Google Cloud Console
                      </button>
                      {status?.connected && (
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={handleDisconnect}
                          disabled={busy}
                        >
                          Отключить Google
                        </button>
                      )}
                      {status?.configured && !status.connected && (
                        <button
                          type="button"
                          className="btn btn--sm btn--primary"
                          onClick={onConnect}
                          disabled={connecting || busy}
                        >
                          {connecting ? 'Ожидаем вход в браузере…' : 'Войти через Google'}
                        </button>
                      )}
                      <span className="hint">{googleStatusText}</span>
                    </div>
                  </>
                )}
              </div>
            )}

            {tab === 'services' && (
              <>
                <div className="settings-section">
                  <h3>Битрикс</h3>
                  <p>
                    Адрес вашего портала. Он откроется во встроенном окне с отдельным профилем;
                    сессия сохраняется между запусками.
                  </p>
                  <div className="field">
                    <label htmlFor="bitrix-url">Адрес портала</label>
                    <input
                      id="bitrix-url"
                      value={bitrixUrl}
                      onChange={(event) => setBitrixUrl(event.target.value)}
                      placeholder="https://company.bitrix24.ru"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                </div>

                <div className="settings-section">
                  <h3>Веб-сервисы и профили</h3>
                  <p>
                    Каждый сервис работает в отдельном окне со своим профилем — cookies и сессии не
                    смешиваются. Профили хранятся в{' '}
                    <code>%APPDATA%\itsworkspace\Partitions</code>.
                  </p>
                  <div className="service-list">
                    {WEB_SERVICES.map((service) => {
                      const meta = MODULE_MAP[service.id]
                      return (
                        <div className="service-row" key={service.id}>
                          <img src={meta.icon} alt="" />
                          <span className="svc-name">{meta.label}</span>
                          <span className="svc-url">
                            {service.id === 'bitrix'
                              ? bitrixUrl.trim() || 'адрес не задан'
                              : service.url}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                  <span className="hint">
                    Включать и выключать модули можно на вкладке «Модули».
                  </span>
                </div>
              </>
            )}

            {tab === 'notifications' && (
              <div className="settings-section">
                <h3>Напоминания календаря</h3>
                <p>
                  Уведомления копятся в центре уведомлений (колокольчик в верхней панели) и
                  показываются системным тостом Windows, пока приложение запущено — в том числе
                  свёрнутым в трей.
                </p>
                <label className="module-row module-row--plain">
                  <span className="module-row-text">
                    <span className="module-row-label">Напоминать о событиях</span>
                    <span className="module-row-hint">
                      Показывать уведомление перед началом события
                    </span>
                  </span>
                  <span className="switch">
                    <input
                      type="checkbox"
                      checked={notificationsEnabled}
                      onChange={(event) => setNotificationsEnabled(event.target.checked)}
                      aria-label="Напоминать о событиях календаря"
                    />
                    <span className="switch-track" />
                  </span>
                </label>
                <div className="field">
                  <label htmlFor="reminder-minutes">Напоминать заранее</label>
                  <select
                    id="reminder-minutes"
                    value={reminderMinutes}
                    onChange={(event) => setReminderMinutes(Number(event.target.value))}
                    disabled={!notificationsEnabled}
                  >
                    {REMINDER_MINUTES.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        за {minutes} минут
                      </option>
                    ))}
                  </select>
                </div>
                <span className="hint">
                  Уведомления о письмах — в следующих версиях. Сервисные сообщения (ошибки
                  синхронизации, вход в Google) всегда остаются в центре уведомлений.
                </span>
              </div>
            )}

            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}

            <div className="settings-footer">
              <span className="hint">itsworkspace 0.1.0</span>
              <div className="spacer" />
              <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
                Отмена
              </button>
              <button type="submit" className="btn btn--primary" disabled={busy}>
                {busy ? 'Сохраняем…' : 'Сохранить'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
