import { app, BrowserWindow, Menu, nativeImage, nativeTheme, Tray } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadBundledOAuth } from './bundledConfig'
import { Cache } from './cache'
import { GoogleService } from './google'
import { registerIpc } from './ipc'
import { NotificationService } from './notifications'
import { ReminderService } from './reminders'
import { SettingsStore } from './settings'
import { WebModuleManager } from './webviews'

app.setName('itsworkspace')
app.setAppUserModelId('com.itsliventsev.itsworkspace')
app.setPath('userData', join(app.getPath('appData'), 'itsworkspace'))

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false

let settingsStore: SettingsStore
let cache: Cache
let google: GoogleService
let notifications: NotificationService
let reminders: ReminderService
const web = new WebModuleManager()

function resource(name: string): string {
  return app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), 'resources', name)
}

function showMainWindow(): void {
  if (!mainWindow) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function initialDark(): boolean {
  const theme = settingsStore?.settings.theme ?? 'light'
  return theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors)
}

function createWindow(): void {
  const dark = initialDark()
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1040,
    minHeight: 680,
    show: false,
    backgroundColor: dark ? '#000000' : '#ffffff',
    title: 'itsworkspace',
    icon: resource('icon.png'),
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: dark ? '#1d1d1d' : '#f2f1ec',
      symbolColor: dark ? '#f4f4f1' : '#161616',
      height: 40
    },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.setMenuBarVisibility(false)
  web.attach(mainWindow)

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    if (process.env.ITS_SMOKE === '1') {
      setTimeout(async () => {
        try {
          if (!mainWindow) return
          const image = await mainWindow.webContents.capturePage()
          const out = process.env.ITS_SMOKE_OUT
          if (out) writeFileSync(out, image.toPNG())
        } catch (error) {
          console.error('smoke capture:', error)
        } finally {
          isQuitting = true
          app.quit()
        }
      }, 2500)
    }
  })

  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    const query: Record<string, string> = {}
    if (process.env.ITS_START_VIEW) query.view = process.env.ITS_START_VIEW
    if (process.env.ITS_START_THEME) query.theme = process.env.ITS_START_THEME
    if (process.env.ITS_START_PANEL) query.panel = process.env.ITS_START_PANEL
    if (process.env.ITS_START_ACCENT) query.accent = process.env.ITS_START_ACCENT
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'), { query })
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function createTray(): void {
  try {
    const icon = nativeImage.createFromPath(resource('tray.png'))
    if (icon.isEmpty()) return
    tray = new Tray(icon)
    tray.setToolTip('itsworkspace')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Открыть itsworkspace', click: showMainWindow },
        { type: 'separator' },
        {
          label: 'Выход',
          click: () => {
            isQuitting = true
            app.quit()
          }
        }
      ])
    )
    tray.on('click', showMainWindow)
  } catch (error) {
    console.warn('tray:', error)
  }
}

app.on('second-instance', showMainWindow)
app.on('before-quit', () => {
  isQuitting = true
  reminders?.stop()
})
app.on('window-all-closed', () => {
  if (!tray) app.quit()
})

void app.whenReady().then(() => {
  settingsStore = new SettingsStore()
  cache = new Cache()
  google = new GoogleService(() => settingsStore.settings, cache, loadBundledOAuth())
  notifications = new NotificationService(
    () => mainWindow,
    () => settingsStore.settings.notificationsEnabled
  )
  reminders = new ReminderService(cache, notifications, () => settingsStore.settings)
  registerIpc({ settings: settingsStore, google, web, notifications })
  createWindow()
  createTray()
  reminders.start()
  app.on('activate', showMainWindow)
})
