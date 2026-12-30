import { app, BrowserWindow, session, shell, WebContentsView } from 'electron'
import type { Rect, WebModuleId } from '../shared/types'

const MODULES: Record<WebModuleId, { url: string; partition: string }> = {
  yandex: { url: 'https://mail.yandex.ru/', partition: 'persist:itsworkspace-yandex' },
  gmail: { url: 'https://mail.google.com/', partition: 'persist:itsworkspace-gmail' },
  owa: { url: 'https://owa.mos.ru/owa', partition: 'persist:itsworkspace-owa' },
  bitrix: { url: '', partition: 'persist:itsworkspace-bitrix' },
  telemost: { url: 'https://telemost.yandex.ru/', partition: 'persist:itsworkspace-telemost' }
}

function cleanUserAgent(): string {
  return app.userAgentFallback.replace(/\s(?:itsworkspace|Electron)\/[\d.]+/g, '')
}

/**
 * Каждый внешний сервис живёт в своём WebContentsView со своей постоянной
 * партицией (cookies, localStorage, сессия). Вью создаётся лениво — только при
 * первом открытии модуля, чтобы не держать все Chromium-процессы сразу.
 */
export class WebModuleManager {
  private win: BrowserWindow | null = null
  private views = new Map<WebModuleId, WebContentsView>()
  private loadedUrls = new Map<WebModuleId, string>()
  private current: WebModuleId | null = null
  private bounds: Rect = { x: 0, y: 0, width: 0, height: 0 }

  attach(win: BrowserWindow): void {
    this.win = win
    win.on('closed', () => {
      this.win = null
      this.current = null
      this.views.clear()
    })
    win.on('resize', () => this.applyBounds())
  }

  show(id: WebModuleId, url: string, bounds: Rect): void {
    if (!this.win) return
    const target = (url || MODULES[id].url).trim()
    if (!target) return

    if (this.current && this.current !== id) this.detachCurrent()

    let view = this.views.get(id)
    if (!view) {
      const part = session.fromPartition(MODULES[id].partition)
      part.setUserAgent(cleanUserAgent())
      view = new WebContentsView({
        webPreferences: {
          session: part,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
          spellcheck: true
        }
      })
      view.setBackgroundColor('#ffffff')
      view.webContents.setWindowOpenHandler(({ url: next }) => {
        if (/^https?:\/\//i.test(next)) void shell.openExternal(next)
        return { action: 'deny' }
      })
      view.webContents.on('did-fail-load', (_event, code, description, validatedUrl, isMainFrame) => {
        if (isMainFrame && code !== -3) {
          console.warn(`[web:${id}] не загрузилось ${validatedUrl}: ${description} (${code})`)
        }
      })
      this.views.set(id, view)
    }

    if (this.loadedUrls.get(id) !== target) {
      this.loadedUrls.set(id, target)
      void view.webContents.loadURL(target).catch((err) => {
        console.warn(`[web:${id}] loadURL:`, err instanceof Error ? err.message : err)
      })
    }

    this.win.contentView.addChildView(view)
    this.current = id
    this.bounds = bounds
    this.applyBounds()
    view.webContents.focus()
  }

  hide(id: WebModuleId): void {
    if (this.current === id) this.detachCurrent()
  }

  setBounds(id: WebModuleId, bounds: Rect): void {
    if (this.current !== id) return
    this.bounds = bounds
    this.applyBounds()
  }

  openExternal(url: string): void {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  }

  private detachCurrent(): void {
    if (!this.current || !this.win) {
      this.current = null
      return
    }
    const view = this.views.get(this.current)
    if (view) {
      try {
        this.win.contentView.removeChildView(view)
      } catch {
        /* вью уже отсоединено */
      }
    }
    this.current = null
  }

  private applyBounds(): void {
    if (!this.win || !this.current) return
    const view = this.views.get(this.current)
    if (!view) return
    const { x, y, width, height } = this.bounds
    view.setBounds({
      x: Math.max(0, Math.round(x)),
      y: Math.max(0, Math.round(y)),
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height))
    })
  }
}
