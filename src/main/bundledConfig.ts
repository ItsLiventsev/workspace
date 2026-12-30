import { app } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface BundledOAuth {
  clientId: string
  clientSecret: string
}

/**
 * Встроенный OAuth-клиент приложения. Заполняется один раз владельцем
 * (OAuth-клиент типа «Десктопное приложение» в Google Cloud Console),
 * после чего пользователю доступен вход одной кнопкой «Войти через Google»
 * без ввода Client ID/Secret в настройках.
 *
 * Для desktop-приложений Google client_secret не является конфиденциальным:
 * он вшивается в приложение (RFC 8252 / Google OAuth для native apps).
 */
export function loadBundledOAuth(): BundledOAuth | null {
  const file = app.isPackaged
    ? join(process.resourcesPath, 'oauth.json')
    : join(app.getAppPath(), 'resources', 'oauth.json')
  try {
    if (!existsSync(file)) return null
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
      googleClientId?: string
      googleClientSecret?: string
    }
    const clientId = String(parsed.googleClientId || '').trim()
    const clientSecret = String(parsed.googleClientSecret || '').trim()
    if (!clientId || !clientSecret) return null
    return { clientId, clientSecret }
  } catch {
    return null
  }
}
