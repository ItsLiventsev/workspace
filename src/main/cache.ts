import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { CalendarEvent, CalendarInfo } from '../shared/types'

function eventStart(ev: CalendarEvent): number {
  return Date.parse(ev.start)
}

function eventEnd(ev: CalendarEvent): number {
  const end = Date.parse(ev.end)
  if (Number.isNaN(end)) return eventStart(ev)
  // Событие без конца (встречается у all-day) считаем длительностью в день.
  return end <= eventStart(ev) ? eventStart(ev) + 24 * 60 * 60 * 1000 : end
}

/**
 * Локальный кэш календаря на встроенном node:sqlite (Node 24 в Electron).
 * Нужен для мгновенного рендера и просмотра при недоступной сети.
 */
export class Cache {
  private db: DatabaseSync

  constructor() {
    const dir = app.getPath('userData')
    mkdirSync(dir, { recursive: true })
    this.db = new DatabaseSync(join(dir, 'calendar-cache.sqlite'))
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS calendars (
        account TEXT NOT NULL,
        id TEXT NOT NULL,
        json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (account, id)
      );
      CREATE TABLE IF NOT EXISTS events (
        account TEXT NOT NULL,
        calendar_id TEXT NOT NULL,
        id TEXT NOT NULL,
        json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (account, calendar_id, id)
      );
    `)
  }

  saveCalendars(account: string, calendars: CalendarInfo[]): void {
    const stmt = this.db.prepare(
      `INSERT INTO calendars (account, id, json, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(account, id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`
    )
    for (const calendar of calendars) {
      stmt.run(account, calendar.id, JSON.stringify(calendar), Date.now())
    }
  }

  getCalendars(account: string): CalendarInfo[] {
    const rows = this.db
      .prepare('SELECT json FROM calendars WHERE account = ? ORDER BY rowid')
      .all(account) as unknown as Array<{ json: string }>
    const result: CalendarInfo[] = []
    for (const row of rows) {
      try {
        result.push(JSON.parse(row.json) as CalendarInfo)
      } catch {
        /* повреждённая запись — пропускаем */
      }
    }
    return result
  }

  clearCalendars(account: string): void {
    this.db.prepare('DELETE FROM calendars WHERE account = ?').run(account)
  }

  /**
   * Заменяет события календаря внутри запрошенного окна: то, что пришло из API,
   * обновляет кэш, а то, что в окне было, но больше не пришло, удаляется.
   */
  replaceRange(account: string, calendarId: string, timeMin: string, timeMax: string, events: CalendarEvent[]): void {
    const tMin = Date.parse(timeMin)
    const tMax = Date.parse(timeMax)
    const rows = this.db
      .prepare('SELECT id, json FROM events WHERE account = ? AND calendar_id = ?')
      .all(account, calendarId) as unknown as Array<{ id: string; json: string }>
    const freshIds = new Set(events.map((ev) => ev.id))
    const del = this.db.prepare('DELETE FROM events WHERE account = ? AND calendar_id = ? AND id = ?')
    for (const row of rows) {
      if (freshIds.has(row.id)) continue
      try {
        const ev = JSON.parse(row.json) as CalendarEvent
        const start = eventStart(ev)
        if (!Number.isNaN(tMin) && !Number.isNaN(tMax) && start >= tMin && start < tMax) {
          del.run(account, calendarId, row.id)
        }
      } catch {
        del.run(account, calendarId, row.id)
      }
    }
    this.upsertEvents(account, calendarId, events)
  }

  upsertEvents(account: string, calendarId: string, events: CalendarEvent[]): void {
    const stmt = this.db.prepare(
      `INSERT INTO events (account, calendar_id, id, json, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(account, calendar_id, id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`
    )
    for (const ev of events) {
      stmt.run(account, calendarId, ev.id, JSON.stringify(ev), Date.now())
    }
  }

  getEvents(account: string, timeMin: string, timeMax: string): CalendarEvent[] {
    const min = Date.parse(timeMin)
    const max = Date.parse(timeMax)
    const rows = this.db
      .prepare('SELECT json FROM events WHERE account = ?')
      .all(account) as unknown as Array<{ json: string }>
    const result: CalendarEvent[] = []
    for (const row of rows) {
      try {
        const ev = JSON.parse(row.json) as CalendarEvent
        if (Number.isNaN(min) || Number.isNaN(max)) {
          result.push(ev)
          continue
        }
        if (eventStart(ev) < max && eventEnd(ev) > min) result.push(ev)
      } catch {
        /* пропускаем */
      }
    }
    return result
  }

  getAllEvents(): CalendarEvent[] {
    const rows = this.db.prepare('SELECT json FROM events').all() as unknown as Array<{ json: string }>
    const result: CalendarEvent[] = []
    for (const row of rows) {
      try {
        result.push(JSON.parse(row.json) as CalendarEvent)
      } catch {
        /* пропускаем */
      }
    }
    return result
  }

  deleteEvent(account: string, calendarId: string, eventId: string): void {
    this.db.prepare('DELETE FROM events WHERE account = ? AND calendar_id = ? AND id = ?').run(account, calendarId, eventId)
  }

  clearAll(account: string): void {
    this.clearCalendars(account)
    this.db.prepare('DELETE FROM events WHERE account = ?').run(account)
  }
}
