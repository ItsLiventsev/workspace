import { app, BrowserWindow, ipcMain } from 'electron'
import type { EventPayload, NotificationInput, Rect, Settings, WebModuleId } from '../shared/types'
import type { GoogleService } from './google'
import type { NotificationService } from './notifications'
import type { SettingsStore } from './settings'
import type { WebModuleManager } from './webviews'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (...args: any[]) => unknown

export function registerIpc(options: {
  settings: SettingsStore
  google: GoogleService
  web: WebModuleManager
  notifications: NotificationService
}): void {
  const { settings, google, web, notifications } = options

  const handle = (channel: string, fn: Handler): void => {
    ipcMain.handle(channel, async (_event, ...args: unknown[]) => {
      try {
        return { ok: true, data: await fn(...args) }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    })
  }

  handle('settings:get', () => settings.settings)
  handle('settings:save', (next: Settings) => {
    const prev = settings.settings
    const saved = settings.save(next)
    const googleChanged =
      prev.googleClientId !== saved.googleClientId ||
      prev.googleClientSecret !== saved.googleClientSecret
    if (!google.status().bundledClient && googleChanged && google.status().connected) {
      google.disconnect()
    }
    return saved
  })

  handle('google:status', () => google.status())
  handle('google:connect', () => google.connect())
  handle('google:disconnect', () => google.disconnect())

  handle('calendar:calendars', () => google.listCalendars())
  handle(
    'calendar:events',
    (args: { calendarIds: string[]; timeMin: string; timeMax: string }) =>
      google.listEvents(args.calendarIds, args.timeMin, args.timeMax)
  )
  handle('calendar:create', (payload: EventPayload) => google.createEvent(payload))
  handle('calendar:update', (payload: EventPayload) => google.updateEvent(payload))
  handle('calendar:delete', (args: { calendarId: string; eventId: string }) =>
    google.deleteEvent(args.calendarId, args.eventId)
  )

  handle('web:show', (args: { id: WebModuleId; url: string; bounds: Rect }) => {
    web.show(args.id, args.url, args.bounds)
  })
  handle('web:hide', (args: { id: WebModuleId }) => {
    web.hide(args.id)
  })
  handle('web:bounds', (args: { id: WebModuleId; bounds: Rect }) => {
    web.setBounds(args.id, args.bounds)
  })
  handle('web:openExternal', (url: string) => {
    web.openExternal(url)
  })

  handle('notifications:list', () => notifications.list())
  handle('notifications:markAllRead', () => notifications.markAllRead())
  handle('notifications:clear', () => notifications.clear())
  handle('notifications:push', (input: NotificationInput) =>
    notifications.push({ ...input, native: false })
  )

  ipcMain.on('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })
  ipcMain.on('window:overlay', (event, dark: boolean) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || process.platform !== 'win32') return
    try {
      win.setTitleBarOverlay({
        color: dark ? '#1d1d1d' : '#f2f1ec',
        symbolColor: dark ? '#f4f4f1' : '#161616',
        height: 40
      })
    } catch {
      /* оверлей недоступен в этой сборке ОС */
    }
  })
  ipcMain.on('app:quit', () => app.quit())
}
