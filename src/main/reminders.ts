import type { Settings } from '../shared/types'
import type { Cache } from './cache'
import type { NotificationService } from './notifications'

function timeLabel(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
}

/**
 * Напоминания о событиях календаря за 10 минут.
 * Работает по локальному кэшу: событие попадёт сюда, если календарь открывался
 * и события были загружены. Таймер тикает раз в 30 секунд, в том числе когда
 * окно свёрнуто в трей.
 */
export class ReminderService {
  private timer: NodeJS.Timeout | null = null
  private kickoff: NodeJS.Timeout | null = null

  constructor(
    private readonly cache: Cache,
    private readonly notifications: NotificationService,
    private readonly getSettings: () => Settings
  ) {}

  start(): void {
    this.stop()
    this.kickoff = setTimeout(() => this.tick(), 6_000)
    this.timer = setInterval(() => this.tick(), 30_000)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    if (this.kickoff) clearTimeout(this.kickoff)
    this.timer = null
    this.kickoff = null
  }

  tick(): void {
    const settings = this.getSettings()
    if (!settings.notificationsEnabled) return
    const leadMs = Math.max(1, settings.reminderMinutes || 10) * 60 * 1000
    const now = Date.now()
    for (const event of this.cache.getAllEvents()) {
      if (event.allDay) continue
      const start = Date.parse(event.start)
      if (Number.isNaN(start)) continue
      const diff = start - now
      if (diff <= 0 || diff > leadMs) continue
      const key = `calendar:${event.calendarId}:${event.id}:${event.start}`
      if (this.notifications.wasSent(key)) continue
      this.notifications.markSent(key)
      const minutes = Math.max(1, Math.round(diff / 60000))
      const prefix = minutes <= 1 ? 'через минуту' : `через ${minutes} мин`
      this.notifications.push({
        kind: 'calendar',
        level: 'info',
        title: `Скоро событие: ${event.summary}`,
        body: `Начало ${prefix} — в ${timeLabel(event.start)}${event.location ? ` · ${event.location}` : ''}`,
        dedupeKey: key,
        native: true
      })
    }
  }
}
