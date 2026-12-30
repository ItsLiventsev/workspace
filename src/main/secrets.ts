import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

function dir(): string {
  return app.getPath('userData')
}

/**
 * Секреты (токены) храним в Диспетчере учётных данных Windows через DPAPI,
 * который Electron предоставляет как safeStorage. Если шифрование недоступно,
 * кладём рядом обычный JSON — с явным суффиксом, чтобы это было видно.
 */
export function saveSecret<T>(name: string, value: T): void {
  const encFile = join(dir(), `${name}.enc`)
  const plainFile = join(dir(), `${name}.json`)
  const json = JSON.stringify(value)
  if (safeStorage.isEncryptionAvailable()) {
    writeFileSync(encFile, safeStorage.encryptString(json))
    if (existsSync(plainFile)) rmSync(plainFile)
  } else {
    writeFileSync(plainFile, json, 'utf8')
    if (existsSync(encFile)) rmSync(encFile)
  }
}

export function loadSecret<T>(name: string): T | null {
  const encFile = join(dir(), `${name}.enc`)
  const plainFile = join(dir(), `${name}.json`)
  try {
    if (existsSync(encFile) && safeStorage.isEncryptionAvailable()) {
      return JSON.parse(safeStorage.decryptString(readFileSync(encFile))) as T
    }
    if (existsSync(plainFile)) {
      return JSON.parse(readFileSync(plainFile, 'utf8')) as T
    }
  } catch {
    return null
  }
  return null
}

export function clearSecret(name: string): void {
  for (const file of [`${name}.enc`, `${name}.json`]) {
    const full = join(dir(), file)
    if (existsSync(full)) rmSync(full)
  }
}
