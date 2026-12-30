export type WebModuleId = 'yandex' | 'gmail' | 'owa' | 'bitrix' | 'telemost'
export type AppModuleId = 'calendar' | WebModuleId | 'notes'
export type ThemeSetting = 'light' | 'dark' | 'system'
export type AccentName = 'steel' | 'olive' | 'plum' | 'ochre' | 'violet' | 'green' | 'clay'

export const MODULE_IDS: AppModuleId[] = [
  'calendar',
  'yandex',
  'gmail',
  'owa',
  'bitrix',
  'telemost',
  'notes'
]

export const DEFAULT_MODULE_VISIBILITY: Record<AppModuleId, boolean> = {
  calendar: true,
  yandex: true,
  gmail: true,
  owa: true,
  bitrix: true,
  telemost: true,
  notes: true
}

export const ACCENT_NAMES: AccentName[] = [
  'steel',
  'olive',
  'plum',
  'ochre',
  'violet',
  'green',
  'clay'
]

export const REMINDER_MINUTES = [5, 10, 15, 30]

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Settings {
  googleClientId: string
  googleClientSecret: string
  bitrixUrl: string
  notificationsEnabled: boolean
  reminderMinutes: number
  theme: ThemeSetting
  accent: AccentName
  moduleVisibility: Record<AppModuleId, boolean>
}

export interface GoogleStatus {
  configured: boolean
  connected: boolean
  email: string | null
  bundledClient: boolean
}

export interface CalendarInfo {
  id: string
  summary: string
  color: string
  primary: boolean
}

export interface CalendarEvent {
  id: string
  calendarId: string
  summary: string
  description: string
  location: string
  start: string
  end: string
  allDay: boolean
  color: string
  htmlLink: string
  recurringEventId: string | null
  status: string
}

export interface EventsResult {
  events: CalendarEvent[]
  fromCache: boolean
  error: string | null
}

export interface EventPayload {
  calendarId: string
  eventId?: string
  summary: string
  description?: string
  location?: string
  start: string
  end: string
  allDay: boolean
}

export type NotificationKind = 'calendar' | 'system' | 'mail' | 'bitrix'
export type NotificationLevel = 'info' | 'success' | 'warning' | 'error'

export interface ServiceNotification {
  id: string
  kind: NotificationKind
  level: NotificationLevel
  title: string
  body: string
  createdAt: number
  read: boolean
  dedupeKey?: string
}

export interface NotificationInput {
  kind: NotificationKind
  level?: NotificationLevel
  title: string
  body: string
  dedupeKey?: string
  native?: boolean
}

export interface ItsApi {
  getSettings(): Promise<Settings>
  saveSettings(settings: Settings): Promise<Settings>
  google: {
    status(): Promise<GoogleStatus>
    connect(): Promise<GoogleStatus>
    disconnect(): Promise<GoogleStatus>
    listCalendars(): Promise<CalendarInfo[]>
    listEvents(calendarIds: string[], timeMin: string, timeMax: string): Promise<EventsResult>
    createEvent(payload: EventPayload): Promise<CalendarEvent>
    updateEvent(payload: EventPayload): Promise<CalendarEvent>
    deleteEvent(calendarId: string, eventId: string): Promise<void>
  }
  web: {
    show(id: WebModuleId, url: string, bounds: Rect): Promise<void>
    hide(id: WebModuleId): Promise<void>
    setBounds(id: WebModuleId, bounds: Rect): Promise<void>
    openExternal(url: string): Promise<void>
  }
  notifications: {
    list(): Promise<ServiceNotification[]>
    markAllRead(): Promise<ServiceNotification[]>
    clear(): Promise<ServiceNotification[]>
    push(input: NotificationInput): Promise<ServiceNotification[]>
    onChanged(callback: (items: ServiceNotification[]) => void): void
  }
  app: {
    quit(): void
    minimize(): void
    setTitleBarOverlay(dark: boolean): void
    onNavigate(callback: (module: AppModuleId) => void): void
  }
}
