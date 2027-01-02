import { tr } from './i18n';
/**
 * Диагностика окружения itsnotes: локальное хранилище, секреты, синхронизация,
 * ИИ и папка-vault. Отчёт никогда не содержит значений паролей и API-ключей —
 * только факты наличия и конфигурацию.
 */
import type { AppSettings } from './settings';

export type DiagnosticStatus = 'ok' | 'warn' | 'error';

export interface DiagnosticCheck {
  id: string;
  label: string;
  status: DiagnosticStatus;
  detail: string;
}

export interface StorageMeasure {
  available: boolean;
  bytes: number;
  keys: number;
  /** В localStorage остались значения секретов старого формата. */
  hasLegacySecrets: boolean;
}

/** Порог предупреждения о заполнении localStorage (~4 МБ из типичных 5 МБ). */
export const STORAGE_WARN_BYTES = 4 * 1024 * 1024;

/** Измеряет localStorage безопасно; значения секретов не возвращает. */
export function measureLocalStorage(): StorageMeasure {
  try {
    if (typeof localStorage === 'undefined') {
      return { available: false, bytes: 0, keys: 0, hasLegacySecrets: false };
    }
    let bytes = 0;
    let keys = 0;
    let hasLegacySecrets = false;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key === null) continue;
      keys += 1;
      const value = localStorage.getItem(key) ?? '';
      bytes += (key.length + value.length) * 2;
      if (key === 'itsnotes.settings') {
        try {
          const parsed = JSON.parse(value) as { webdavPass?: unknown; ai?: { apiKey?: unknown } };
          if (
            (typeof parsed.webdavPass === 'string' && parsed.webdavPass.trim().length > 0) ||
            (typeof parsed.ai?.apiKey === 'string' && parsed.ai.apiKey.trim().length > 0)
          ) {
            hasLegacySecrets = true;
          }
        } catch {
          /* битый JSON — не повод падать */
        }
      }
    }
    return { available: true, bytes, keys, hasLegacySecrets };
  } catch {
    return { available: false, bytes: 0, keys: 0, hasLegacySecrets: false };
  }
}

export interface DiagnosticsOptions {
  secureSecrets?: boolean;
  desktop?: boolean;
  vaultRoot?: string | null;
  vaultAccessible?: boolean | null;
  storage?: StorageMeasure;
}

function safeHost(url: string): string {
  try {
    return new URL(url).host || tr("адрес указан");
  } catch {
    return tr("адрес указан");
  }
}

/** Собирает список проверок окружения по настройкам и параметрам среды. */
export function collectDiagnostics(
  settings: AppSettings,
  opts: DiagnosticsOptions = {},
): DiagnosticCheck[] {
  const checks: DiagnosticCheck[] = [];

  const storage = opts.storage ?? measureLocalStorage();
  if (!storage.available) {
    checks.push({
      id: 'storage',
      label: tr("Локальное хранилище"),
      status: 'error',
      detail: tr("localStorage недоступен — заметки в браузере не сохранятся."),
    });
  } else if (storage.hasLegacySecrets) {
    checks.push({
      id: 'storage',
      label: tr("Локальное хранилище"),
      status: 'warn',
      detail: tr("В localStorage найдены секреты старого формата — они будут перенесены в хранилище и удалены из настроек."),
    });
  } else if (storage.bytes >= STORAGE_WARN_BYTES) {
    checks.push({
      id: 'storage',
      label: tr("Локальное хранилище"),
      status: 'warn',
      detail: tr("Занято {0} КБ ({1} ключей) — близко к лимиту localStorage.", Math.round(storage.bytes / 1024), storage.keys),
    });
  } else {
    checks.push({
      id: 'storage',
      label: tr("Локальное хранилище"),
      status: 'ok',
      detail: tr("Доступно: {0} ключей, ~{1} КБ.", storage.keys, Math.round(storage.bytes / 1024)),
    });
  }

  const secureSecrets = opts.secureSecrets !== false;
  checks.push({
    id: 'secrets',
    label: tr("Хранение секретов"),
    status: secureSecrets ? 'ok' : 'warn',
    detail: secureSecrets
      ? tr("Защищённое хранилище ОС (safeStorage) для ключа ИИ и пароля WebDAV.")
      : tr("Веб-режим: ключ ИИ и пароль WebDAV живут только в памяти до перезагрузки."),
  });

  if (settings.syncMode === 'webdav') {
    const url = settings.webdavUrl.trim();
    if (!url) {
      checks.push({
        id: 'sync',
        label: tr("Синхронизация WebDAV"),
        status: 'warn',
        detail: tr("WebDAV выбран, но адрес сервера не указан."),
      });
    } else if (!/^https:\/\//i.test(url)) {
      checks.push({
        id: 'sync',
        label: tr("Синхронизация WebDAV"),
        status: 'warn',
        detail: tr("Адрес {0} без HTTPS; пароль {1}.", safeHost(url), settings.webdavPass ? 'задан' : 'не задан'),
      });
    } else {
      checks.push({
        id: 'sync',
        label: tr("Синхронизация WebDAV"),
        status: 'ok',
        detail: tr("Сервер {0}, пароль {1}.", safeHost(url), settings.webdavPass ? 'задан' : 'не задан'),
      });
    }
  } else {
    checks.push({
      id: 'sync',
      label: tr("Синхронизация"),
      status: 'ok',
      detail: tr("Режим папки: синхронизацию выполняет клиент облачного диска."),
    });
  }

  if (!settings.ai.enabled) {
    checks.push({
      id: 'ai',
      label: tr("ИИ-помощник"),
      status: 'ok',
      detail: tr("Выключен в настройках."),
    });
  } else if (settings.ai.provider === 'ollama') {
    checks.push({
      id: 'ai',
      label: tr("ИИ-помощник"),
      status: 'ok',
      detail: tr("Ollama (локально), ключ не требуется."),
    });
  } else if (!settings.ai.apiKey.trim()) {
    checks.push({
      id: 'ai',
      label: tr("ИИ-помощник"),
      status: 'warn',
      detail: tr("Провайдер {0}: API-ключ не задан.", settings.ai.provider),
    });
  } else if (!settings.ai.baseUrl.trim()) {
    checks.push({
      id: 'ai',
      label: tr("ИИ-помощник"),
      status: 'warn',
      detail: tr("Провайдер {0}: не указан адрес API.", settings.ai.provider),
    });
  } else if (!/^https:\/\//i.test(settings.ai.baseUrl.trim()) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(settings.ai.baseUrl.trim())) {
    checks.push({
      id: 'ai',
      label: tr("ИИ-помощник"),
      status: 'warn',
      detail: tr("Адрес API {0} без HTTPS (кроме localhost).", safeHost(settings.ai.baseUrl)),
    });
  } else {
    checks.push({
      id: 'ai',
      label: tr("ИИ-помощник"),
      status: 'ok',
      detail: tr("Провайдер {0}, модель {1}, ключ задан.", settings.ai.provider, settings.ai.model || 'по умолчанию'),
    });
  }

  if (opts.desktop) {
    if (!opts.vaultRoot) {
      checks.push({
        id: 'vault',
        label: tr("Папка vault"),
        status: 'warn',
        detail: tr("Папка-vault не выбрана — данные браузерного хранилища не синхронизируются с диском."),
      });
    } else if (opts.vaultAccessible === false) {
      checks.push({
        id: 'vault',
        label: tr("Папка vault"),
        status: 'error',
        detail: tr("Нет доступа к выбранной папке vault."),
      });
    } else {
      checks.push({
        id: 'vault',
        label: tr("Папка vault"),
        status: 'ok',
        detail: tr("Доступна: {0}", opts.vaultRoot),
      });
    }
  } else {
    checks.push({
      id: 'vault',
      label: tr("Хранилище"),
      status: 'ok',
      detail: tr("Веб-версия: localStorage/PWA (папка-vault доступна в Electron)."),
    });
  }

  return checks;
}

export function formatDiagnostics(checks: readonly DiagnosticCheck[]): string {
  return checks
    .map((c) => `${c.status === 'ok' ? 'OK' : c.status === 'warn' ? 'WARN' : 'ERROR'} ${c.label}: ${c.detail}`)
    .join('\n');
}