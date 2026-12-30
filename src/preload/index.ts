import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppModuleId,
  EventPayload,
  ItsApi,
  NotificationInput,
  Rect,
  ServiceNotification,
  Settings,
  WebModuleId
} from '../shared/types'

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as
    | { ok: true; data: T }
    | { ok: false; error: string }
  if (!result?.ok) throw new Error(result?.error || 'Неизвестная ошибка')
  return result.data
}

const api: ItsApi = {
  getSettings: () => invoke<Settings>('settings:get'),
  saveSettings: (settings: Settings) => invoke<Settings>('settings:save', settings),
  google: {
    status: () => invoke('google:status'),
    connect: () => invoke('google:connect'),
    disconnect: () => invoke('google:disconnect'),
    listCalendars: () => invoke('calendar:calendars'),
    listEvents: (calendarIds: string[], timeMin: string, timeMax: string) =>
      invoke('calendar:events', { calendarIds, timeMin, timeMax }),
    createEvent: (payload: EventPayload) => invoke('calendar:create', payload),
    updateEvent: (payload: EventPayload) => invoke('calendar:update', payload),
    deleteEvent: (calendarId: string, eventId: string) =>
      invoke('calendar:delete', { calendarId, eventId })
  },
  web: {
    show: (id: WebModuleId, url: string, bounds: Rect) =>
      invoke<void>('web:show', { id, url, bounds }),
    hide: (id: WebModuleId) => invoke<void>('web:hide', { id }),
    setBounds: (id: WebModuleId, bounds: Rect) =>
      invoke<void>('web:bounds', { id, bounds }),
    openExternal: (url: string) => invoke<void>('web:openExternal', url)
  },
  notifications: {
    list: () => invoke<ServiceNotification[]>('notifications:list'),
    markAllRead: () => invoke<ServiceNotification[]>('notifications:markAllRead'),
    clear: () => invoke<ServiceNotification[]>('notifications:clear'),
    push: (input: NotificationInput) => invoke<ServiceNotification[]>('notifications:push', input),
    onChanged: (callback: (items: ServiceNotification[]) => void) => {
      ipcRenderer.on('notifications:changed', (_event, items: ServiceNotification[]) => callback(items))
    }
  },
  app: {
    quit: () => ipcRenderer.send('app:quit'),
    minimize: () => ipcRenderer.send('window:minimize'),
    setTitleBarOverlay: (dark: boolean) => ipcRenderer.send('window:overlay', dark),
    onNavigate: (callback: (module: AppModuleId) => void) => {
      ipcRenderer.on('app:navigate', (_event, module: AppModuleId) => callback(module))
    }
  }
}

contextBridge.exposeInMainWorld('its', api)
