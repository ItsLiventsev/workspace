import { app, BrowserWindow, Notification } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { NotificationInput, ServiceNotification } from '../shared/types'

interface StoreShape {
  items: ServiceNotification[]
  sent: string[]
}

/**
 * Центр сервисных уведомлений.
 *
 * Структура:
 *  - kind: calendar | system | mail | bitrix — откуда пришло;
 *  - level: info | success | warning | error — важность;
 *  - dedupeKey — защита от повторов (одна и та же ошибка/напоминание не чаще раза в 30 минут);
 *  - read — прочитано ли в центре уведомлений;
 *  - native — показывать ли системный тост Windows (напоминания календаря).
 */
export class NotificationService {
  private items: ServiceNotification[] = []
  private sent: string[] = []
  private file: string

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly nativeAllowed: () => boolean
  ) {
    const dir = app.getPath('userData')
    mkdirSync(dir, { recursive: true })
    this.file = join(dir, 'notifications.json')
    this.load()
  }

  private load(): void {
    try {
      if (!existsSync(this.file)) return
      const data = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<StoreShape>
      if (Array.isArray(data.items)) this.items = data.items
      if (Array.isArray(data.sent)) this.sent = data.sent
    } catch {
      /* повреждённый файл — начинаем с чистого */
    }
  }

  private persist(): void {
    try {
      writeFileSync(this.file, JSON.stringify({ items: this.items, sent: this.sent }, null, 2), 'utf8')
    } catch {
      /* диск недоступен — работаем в памяти */
    }
  }

  private emit(): void {
    const win = this.getWindow()
    if (win && !win.isDestroyed()) win.webContents.send('notifications:changed', this.items)
  }

  list(): ServiceNotification[] {
    return this.items
  }

  wasSent(key: string): boolean {
    return this.sent.includes(key)
  }

  markSent(key: string): void {
    if (this.sent.includes(key)) return
    this.sent.push(key)
    if (this.sent.length > 400) this.sent = this.sent.slice(-300)
    this.persist()
  }

  push(input: NotificationInput): ServiceNotification[] {
    const now = Date.now()
    if (input.dedupeKey) {
      const existing = this.items.find(
        (item) => item.dedupeKey === input.dedupeKey && now - item.createdAt < 30 * 60 * 1000
      )
      if (existing) return this.items
    }
    const item: ServiceNotification = {
      id: `n_${now}_${Math.random().toString(36).slice(2, 7)}`,
      kind: input.kind,
      level: input.level || 'info',
      title: input.title,
      body: input.body,
      createdAt: now,
      read: false,
      dedupeKey: input.dedupeKey
    }
    this.items.unshift(item)
    if (this.items.length > 200) this.items.length = 200
    this.persist()
    this.emit()

    if (input.native && this.nativeAllowed() && Notification.isSupported()) {
      const toast = new Notification({ title: item.title, body: item.body })
      toast.on('click', () => {
        const win = this.getWindow()
        if (!win) return
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
        win.webContents.send('app:navigate', 'calendar')
      })
      toast.show()
    }
    return this.items
  }

  markAllRead(): ServiceNotification[] {
    this.items = this.items.map((item) => ({ ...item, read: true }))
    this.persist()
    this.emit()
    return this.items
  }

  clear(): ServiceNotification[] {
    this.items = []
    this.persist()
    this.emit()
    return this.items
  }
}
