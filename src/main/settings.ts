import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ACCENT_NAMES,
  DEFAULT_MODULE_VISIBILITY,
  REMINDER_MINUTES,
  type AccentName,
  type AppModuleId,
  type Settings,
  type ThemeSetting
} from '../shared/types'

const DEFAULTS: Settings = {
  googleClientId: '',
  googleClientSecret: '',
  bitrixUrl: '',
  notificationsEnabled: true,
  reminderMinutes: 10,
  theme: 'light',
  accent: 'steel',
  moduleVisibility: { ...DEFAULT_MODULE_VISIBILITY }
}

function normalizeVisibility(
  input: unknown,
  fallback: Record<AppModuleId, boolean>
): Record<AppModuleId, boolean> {
  const result: Record<AppModuleId, boolean> = { ...fallback }
  if (input && typeof input === 'object') {
    for (const key of Object.keys(DEFAULT_MODULE_VISIBILITY) as AppModuleId[]) {
      const value = (input as Record<string, unknown>)[key]
      if (typeof value === 'boolean') result[key] = value
    }
  }
  return result
}

export class SettingsStore {
  private file: string
  settings: Settings

  constructor() {
    const dir = app.getPath('userData')
    mkdirSync(dir, { recursive: true })
    this.file = join(dir, 'settings.json')
    this.settings = this.normalize(this.read(), DEFAULTS)
  }

  private read(): Partial<Settings> {
    try {
      if (!existsSync(this.file)) return {}
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Settings>
      return typeof parsed === 'object' && parsed ? parsed : {}
    } catch {
      return {}
    }
  }

  private normalize(next: Partial<Settings>, base: Settings): Settings {
    const theme: ThemeSetting =
      next.theme === 'light' || next.theme === 'dark' || next.theme === 'system'
        ? next.theme
        : base.theme
    const accent: AccentName =
      typeof next.accent === 'string' && (ACCENT_NAMES as string[]).includes(next.accent)
        ? (next.accent as AccentName)
        : base.accent
    const reminderMinutes =
      typeof next.reminderMinutes === 'number' && REMINDER_MINUTES.includes(next.reminderMinutes)
        ? next.reminderMinutes
        : base.reminderMinutes
    return {
      googleClientId: String(next.googleClientId ?? base.googleClientId ?? '').trim(),
      googleClientSecret: String(next.googleClientSecret ?? base.googleClientSecret ?? '').trim(),
      bitrixUrl: String(next.bitrixUrl ?? base.bitrixUrl ?? '').trim(),
      notificationsEnabled:
        typeof next.notificationsEnabled === 'boolean'
          ? next.notificationsEnabled
          : base.notificationsEnabled,
      reminderMinutes,
      theme,
      accent,
      moduleVisibility: normalizeVisibility(
        next.moduleVisibility,
        normalizeVisibility(base.moduleVisibility, DEFAULT_MODULE_VISIBILITY)
      )
    }
  }

  save(next: Partial<Settings>): Settings {
    this.settings = this.normalize({ ...this.settings, ...next }, this.settings)
    writeFileSync(this.file, JSON.stringify(this.settings, null, 2), 'utf8')
    return this.settings
  }
}
