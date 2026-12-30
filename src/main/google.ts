import { shell } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type {
  CalendarEvent,
  CalendarInfo,
  EventPayload,
  EventsResult,
  GoogleStatus,
  Settings
} from '../shared/types'
import type { BundledOAuth } from './bundledConfig'
import type { Cache } from './cache'
import { clearSecret, loadSecret, saveSecret } from './secrets'

const API_BASE = 'https://www.googleapis.com/calendar/v3'
const SCOPE = 'https://www.googleapis.com/auth/calendar openid email'
const TOKEN_KEY = 'google-tokens'
const DEFAULT_COLOR = '#2f5b74'

const DEMO_CALENDARS: CalendarInfo[] = [
  { id: 'demo-work', summary: 'Работа', color: '#2f5b74', primary: true },
  { id: 'demo-study', summary: 'Учёба', color: '#5a6a12', primary: false },
  { id: 'demo-personal', summary: 'Личное', color: '#8b3a62', primary: false }
]

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Демо-данные для предпросмотра интерфейса без Google: ITS_DEMO=1 npm start */
function buildDemoEvents(): CalendarEvent[] {
  const base = new Date()
  const day = (offset: number): Date =>
    new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset)
  const color = (calendarId: string): string =>
    DEMO_CALENDARS.find((calendar) => calendar.id === calendarId)?.color || DEFAULT_COLOR
  const timed = (
    id: string,
    calendarId: string,
    summary: string,
    offset: number,
    hour: number,
    minute: number,
    durationMin: number,
    extra: Partial<CalendarEvent> = {}
  ): CalendarEvent => {
    const target = day(offset)
    const start = new Date(target.getFullYear(), target.getMonth(), target.getDate(), hour, minute)
    const end = new Date(start.getTime() + durationMin * 60000)
    return {
      id,
      calendarId,
      summary,
      description: '',
      location: '',
      start: start.toISOString(),
      end: end.toISOString(),
      allDay: false,
      color: color(calendarId),
      htmlLink: '',
      recurringEventId: null,
      status: 'confirmed',
      ...extra
    }
  }
  const allDay = (
    id: string,
    calendarId: string,
    summary: string,
    offset: number,
    days: number,
    extra: Partial<CalendarEvent> = {}
  ): CalendarEvent => ({
    id,
    calendarId,
    summary,
    description: '',
    location: '',
    start: localDateKey(day(offset)),
    end: localDateKey(day(offset + days)),
    allDay: true,
    color: color(calendarId),
    htmlLink: '',
    recurringEventId: null,
    status: 'confirmed',
    ...extra
  })
  return [
    allDay('demo-1', 'demo-work', 'Конференция «Практика и ИИ»', 0, 1, { location: 'Актовый зал' }),
    timed('demo-2', 'demo-work', 'Планёрка команды', 0, 10, 0, 60, { location: 'Кабинет 204' }),
    timed('demo-3', 'demo-study', 'Подготовка к демоэкзамену', 0, 13, 0, 90),
    timed('demo-14', 'demo-work', 'Созвон с руководителем', 0, 13, 30, 30, { location: 'Онлайн' }),
    timed('demo-4', 'demo-personal', 'Обед с коллегами', 0, 15, 30, 60, { location: 'Столовая' }),
    timed('demo-5', 'demo-work', 'Созвон по проекту', 0, 16, 0, 45),
    timed('demo-6', 'demo-work', 'Встреча с коллегами', 1, 9, 30, 45, { location: 'Переговорная' }),
    timed('demo-7', 'demo-study', 'Сетевой практикум', 2, 11, 0, 60),
    timed('demo-8', 'demo-personal', 'Тренировка', 2, 18, 0, 60),
    allDay('demo-9', 'demo-work', 'Командировка', 3, 2, { location: 'Санкт-Петербург' }),
    timed('demo-10', 'demo-work', 'Отчёт по проекту', -1, 15, 0, 60),
    timed('demo-11', 'demo-study', 'Консультация', 4, 10, 0, 45),
    timed('demo-12', 'demo-personal', 'Семейный ужин', 5, 19, 0, 90),
    timed('demo-13', 'demo-work', 'Стратегическая сессия', 6, 9, 0, 120, { location: 'Конференц-зал' })
  ]
}

interface Tokens {
  access_token: string
  refresh_token: string
  expires_at: number
  email: string
}

interface GoogleEventItem {
  id: string
  summary?: string
  description?: string
  location?: string
  status?: string
  htmlLink?: string
  recurringEventId?: string
  start?: { date?: string; dateTime?: string }
  end?: { date?: string; dateTime?: string }
}

export class GoogleService {
  private tokens: Tokens | null
  private readonly demo = process.env.ITS_DEMO === '1'
  private demoEvents: CalendarEvent[] = this.demo ? buildDemoEvents() : []

  constructor(
    private readonly getSettings: () => Settings,
    private readonly cache: Cache,
    private readonly bundled: BundledOAuth | null = null
  ) {
    this.tokens = loadSecret<Tokens>(TOKEN_KEY)
  }

  /**
   * Встроенный OAuth-клиент приложения имеет приоритет над полями настроек:
   * пользователю достаточно нажать «Войти через Google».
   */
  private credentials(): { clientId: string; clientSecret: string } {
    if (this.bundled) return { clientId: this.bundled.clientId, clientSecret: this.bundled.clientSecret }
    const settings = this.getSettings()
    return { clientId: settings.googleClientId, clientSecret: settings.googleClientSecret }
  }

  private account(): string {
    return this.tokens?.email || 'google'
  }

  status(): GoogleStatus {
    if (this.demo) {
      return { configured: true, connected: true, email: 'demo@itsworkspace', bundledClient: true }
    }
    const credentials = this.credentials()
    return {
      configured: Boolean(credentials.clientId && credentials.clientSecret),
      connected: Boolean(this.tokens?.access_token || this.tokens?.refresh_token),
      email: this.tokens?.email || null,
      bundledClient: Boolean(this.bundled)
    }
  }

  disconnect(): GoogleStatus {
    if (this.demo) return this.status()
    const account = this.account()
    this.tokens = null
    clearSecret(TOKEN_KEY)
    this.cache.clearAll(account)
    return this.status()
  }

  async connect(): Promise<GoogleStatus> {
    if (this.demo) return this.status()
    const tokens = await this.oauthFlow()
    this.tokens = tokens
    saveSecret(TOKEN_KEY, tokens)
    return this.status()
  }

  private async oauthFlow(): Promise<Tokens> {
    const { clientId, clientSecret } = this.credentials()
    if (!clientId || !clientSecret) {
      throw new Error('Сначала укажите Google Client ID и Client Secret в настройках')
    }
    const verifier = randomBytes(48).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const state = randomBytes(16).toString('base64url')
    let server: Server | undefined
    let timer: NodeJS.Timeout | undefined
    let redirectUri = ''

    try {
      const code = await new Promise<string>((resolve, reject) => {
        server = createServer((req, res) => {
          const url = new URL(req.url || '/', 'http://127.0.0.1')
          if (url.pathname !== '/oauth2callback') {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
            res.end('Not found')
            return
          }
          const error = url.searchParams.get('error')
          const gotState = url.searchParams.get('state')
          const gotCode = url.searchParams.get('code')
          const ok = !error && gotState === state && Boolean(gotCode)
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' })
          res.end(
            `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>itsworkspace — Google</title></head>` +
              `<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f2f1ec;color:#161616;font-family:system-ui,'Segoe UI',sans-serif">` +
              `<main style="max-width:440px;padding:32px;background:#fff;border:1px solid #e7e5df;border-radius:24px">` +
              `<h1 style="margin:0 0 10px;font-size:22px">${ok ? 'Google подключён' : 'Не удалось подключить Google'}</h1>` +
              `<p style="margin:0;color:#626262;line-height:1.5">${ok ? 'Окно можно закрыть и вернуться в itsworkspace.' : 'Закройте окно и попробуйте войти ещё раз из приложения.'}</p>` +
              `</main></body></html>`
          )
          if (ok && gotCode) resolve(gotCode)
          else reject(new Error(error ? `Google вернул ошибку: ${error}` : 'Не получен код авторизации'))
        })
        server.once('error', reject)
        server.listen(0, '127.0.0.1', () => {
          const { port } = server!.address() as AddressInfo
          redirectUri = `http://127.0.0.1:${port}/oauth2callback`
          const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
          authUrl.searchParams.set('client_id', clientId)
          authUrl.searchParams.set('redirect_uri', redirectUri)
          authUrl.searchParams.set('response_type', 'code')
          authUrl.searchParams.set('scope', SCOPE)
          authUrl.searchParams.set('access_type', 'offline')
          authUrl.searchParams.set('prompt', 'consent')
          authUrl.searchParams.set('state', state)
          authUrl.searchParams.set('code_challenge', challenge)
          authUrl.searchParams.set('code_challenge_method', 'S256')
          void shell.openExternal(authUrl.toString()).catch(reject)
        })
        timer = setTimeout(
          () => reject(new Error('Время ожидания входа в Google истекло (3 минуты)')),
          180_000
        )
      })

      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code_verifier: verifier
        })
      })
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
      if (!response.ok || typeof data.access_token !== 'string') {
        const reason = String(data.error_description || data.error || `HTTP ${response.status}`)
        throw new Error(`Google не выдал токен: ${reason}`)
      }

      const accessToken = data.access_token
      let email = ''
      try {
        const info = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` }
        })
        if (info.ok) {
          const profile = (await info.json()) as { email?: string }
          email = profile.email || ''
        }
      } catch {
        /* email не критичен */
      }

      return {
        access_token: accessToken,
        refresh_token:
          typeof data.refresh_token === 'string' && data.refresh_token
            ? data.refresh_token
            : this.tokens?.refresh_token || '',
        expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
        email: email || this.tokens?.email || ''
      }
    } finally {
      if (timer) clearTimeout(timer)
      server?.close()
    }
  }

  private async ensureToken(force = false): Promise<string> {
    if (!this.tokens) throw new Error('Google Календарь не подключён')
    if (!force && this.tokens.access_token && Date.now() < this.tokens.expires_at - 60_000) {
      return this.tokens.access_token
    }
    if (!this.tokens.refresh_token) {
      throw new Error('Сессия Google истекла — подключите аккаунт заново')
    }
    const { clientId, clientSecret } = this.credentials()
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: this.tokens.refresh_token,
        grant_type: 'refresh_token'
      })
    })
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
    if (!response.ok || typeof data.access_token !== 'string') {
      const reason = String(data.error || `HTTP ${response.status}`)
      throw new Error(`Сессия Google истекла — подключите аккаунт заново (${reason})`)
    }
    this.tokens = {
      ...this.tokens,
      access_token: data.access_token,
      expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000
    }
    saveSecret(TOKEN_KEY, this.tokens)
    return this.tokens.access_token
  }

  private async api<T>(path: string, init?: RequestInit): Promise<T> {
    const request = async (token: string): Promise<Response> =>
      fetch(`${API_BASE}${path}`, {
        ...init,
        headers: {
          ...(init?.headers as Record<string, string> | undefined),
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      })

    let response = await request(await this.ensureToken())
    if (response.status === 401) {
      response = await request(await this.ensureToken(true))
    }
    if (!response.ok) {
      let message = `${response.status} ${response.statusText}`
      try {
        const error = (await response.json()) as { error?: { message?: string } }
        if (error?.error?.message) message = error.error.message
      } catch {
        /* тело не JSON */
      }
      throw new Error(`Google Calendar: ${message}`)
    }
    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  }

  private normalize(item: GoogleEventItem, calendarId: string, color: string): CalendarEvent {
    const allDay = Boolean(item.start?.date && !item.start?.dateTime)
    return {
      id: item.id,
      calendarId,
      summary: item.summary || '(без названия)',
      description: item.description || '',
      location: item.location || '',
      start: item.start?.dateTime || item.start?.date || '',
      end: item.end?.dateTime || item.end?.date || '',
      allDay,
      color,
      htmlLink: item.htmlLink || '',
      recurringEventId: item.recurringEventId || null,
      status: item.status || 'confirmed'
    }
  }

  private toGoogleBody(payload: EventPayload): Record<string, unknown> {
    const body: Record<string, unknown> = {
      summary: payload.summary.trim() || '(без названия)',
      description: payload.description || '',
      location: payload.location || ''
    }
    if (payload.allDay) {
      body.start = { date: payload.start.slice(0, 10) }
      body.end = { date: payload.end.slice(0, 10) }
    } else {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      body.start = { dateTime: payload.start, timeZone }
      body.end = { dateTime: payload.end, timeZone }
    }
    return body
  }

  private colorOf(calendarId: string): string {
    return this.cache.getCalendars(this.account()).find((c) => c.id === calendarId)?.color || DEFAULT_COLOR
  }

  async listCalendars(): Promise<CalendarInfo[]> {
    if (this.demo) return DEMO_CALENDARS
    try {
      const data = await this.api<{ items?: Array<Record<string, unknown>> }>(
        '/users/me/calendarList?maxResults=250&minAccessRole=reader'
      )
      const calendars: CalendarInfo[] = (data.items || []).map((item) => ({
        id: String(item.id),
        summary: String(item.summaryOverride || item.summary || 'Календарь'),
        color: typeof item.backgroundColor === 'string' ? item.backgroundColor : DEFAULT_COLOR,
        primary: Boolean(item.primary)
      }))
      calendars.sort((a, b) => Number(b.primary) - Number(a.primary))
      this.cache.saveCalendars(this.account(), calendars)
      return calendars
    } catch (error) {
      const cached = this.cache.getCalendars(this.account())
      if (cached.length) return cached
      throw error
    }
  }

  async listEvents(calendarIds: string[], timeMin: string, timeMax: string): Promise<EventsResult> {
    if (!calendarIds.length) return { events: [], fromCache: false, error: null }
    if (this.demo) {
      const min = Date.parse(timeMin)
      const max = Date.parse(timeMax)
      const events = this.demoEvents
        .filter(
          (ev) =>
            calendarIds.includes(ev.calendarId) &&
            Date.parse(ev.start) < max &&
            Date.parse(ev.end) > min
        )
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
      return { events, fromCache: false, error: null }
    }
    const account = this.account()
    const colors = new Map(this.cache.getCalendars(account).map((c) => [c.id, c.color]))
    const collected: CalendarEvent[] = []
    let fromCache = false
    let error: string | null = null

    await Promise.all(
      calendarIds.map(async (calendarId) => {
        try {
          const params = new URLSearchParams({
            timeMin,
            timeMax,
            singleEvents: 'true',
            orderBy: 'startTime',
            maxResults: '2500',
            showDeleted: 'false'
          })
          const data = await this.api<{ items?: GoogleEventItem[] }>(
            `/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`
          )
          const events = (data.items || []).map((item) =>
            this.normalize(item, calendarId, colors.get(calendarId) || DEFAULT_COLOR)
          )
          this.cache.replaceRange(account, calendarId, timeMin, timeMax, events)
          collected.push(...events)
        } catch (err) {
          fromCache = true
          error = err instanceof Error ? err.message : String(err)
        }
      })
    )

    if (fromCache) {
      const cached = this.cache
        .getEvents(account, timeMin, timeMax)
        .filter((ev) => calendarIds.includes(ev.calendarId))
      const merged = new Map(collected.map((ev) => [`${ev.calendarId}:${ev.id}`, ev]))
      for (const ev of cached) {
        const key = `${ev.calendarId}:${ev.id}`
        if (!merged.has(key)) merged.set(key, ev)
      }
      collected.length = 0
      collected.push(...merged.values())
    }

    collected.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    return { events: collected, fromCache, error }
  }

  async createEvent(payload: EventPayload): Promise<CalendarEvent> {
    if (this.demo) {
      const event: CalendarEvent = {
        id: `demo-${Date.now()}`,
        calendarId: payload.calendarId,
        summary: payload.summary.trim() || '(без названия)',
        description: payload.description || '',
        location: payload.location || '',
        start: payload.start,
        end: payload.end,
        allDay: payload.allDay,
        color:
          DEMO_CALENDARS.find((calendar) => calendar.id === payload.calendarId)?.color ||
          DEFAULT_COLOR,
        htmlLink: '',
        recurringEventId: null,
        status: 'confirmed'
      }
      this.demoEvents.push(event)
      return event
    }
    const data = await this.api<GoogleEventItem>(
      `/calendars/${encodeURIComponent(payload.calendarId)}/events`,
      { method: 'POST', body: JSON.stringify(this.toGoogleBody(payload)) }
    )
    const event = this.normalize(data, payload.calendarId, this.colorOf(payload.calendarId))
    this.cache.upsertEvents(this.account(), payload.calendarId, [event])
    return event
  }

  async updateEvent(payload: EventPayload): Promise<CalendarEvent> {
    if (!payload.eventId) throw new Error('Не указан идентификатор события')
    if (this.demo) {
      const index = this.demoEvents.findIndex((event) => event.id === payload.eventId)
      if (index < 0) throw new Error('Событие не найдено')
      const updated: CalendarEvent = {
        ...this.demoEvents[index],
        calendarId: payload.calendarId,
        summary: payload.summary.trim() || '(без названия)',
        description: payload.description || '',
        location: payload.location || '',
        start: payload.start,
        end: payload.end,
        allDay: payload.allDay
      }
      this.demoEvents[index] = updated
      return updated
    }
    const data = await this.api<GoogleEventItem>(
      `/calendars/${encodeURIComponent(payload.calendarId)}/events/${encodeURIComponent(payload.eventId)}`,
      { method: 'PATCH', body: JSON.stringify(this.toGoogleBody(payload)) }
    )
    const event = this.normalize(data, payload.calendarId, this.colorOf(payload.calendarId))
    this.cache.upsertEvents(this.account(), payload.calendarId, [event])
    return event
  }

  async deleteEvent(calendarId: string, eventId: string): Promise<void> {
    if (this.demo) {
      this.demoEvents = this.demoEvents.filter((event) => event.id !== eventId)
      return
    }
    await this.api<void>(
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      { method: 'DELETE' }
    )
    this.cache.deleteEvent(this.account(), calendarId, eventId)
  }
}
