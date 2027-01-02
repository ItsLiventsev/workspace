import { tr } from './i18n';

/**
 * Общая нормализация манифеста плагина для pluginHost.ts (parseManifest) и
 * pluginSandbox.ts (normalizeSandboxManifest): разбор JSON-строки/объекта,
 * проверка id и версии по одним шаблонам и с одинаковыми текстами ошибок.
 * Различия контрактов (name/version по умолчанию, права) остаются в модулях.
 */

export const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;
export const VERSION_RE = /^\d+(?:\.\d+){0,3}(?:[-+][0-9A-Za-z.-]+)?$/;

export interface ParsedPluginManifestInput {
  record?: Record<string, unknown>;
  errors: string[];
}

/**
 * Разбирает вход манифеста плагина: JSON-строка (с необязательным BOM) или
 * объект. Возвращает либо `record`, либо `errors` с причиной.
 */
export function parsePluginManifestInput(raw: unknown): ParsedPluginManifestInput {
  let value: unknown = raw;
  if (typeof value === 'string') {
    const text = value.replace(/^\uFEFF/, '').trim();
    if (!text) return { errors: [tr("Манифест плагина пуст.")] };
    try {
      value = JSON.parse(text);
    } catch (e) {
      return {
        errors: [
          tr("Манифест плагина: некорректный JSON — {0}", e instanceof Error ? e.message : String(e)),
        ],
      };
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { errors: [tr("Манифест плагина должен быть объектом.")] };
  }
  return { record: value as Record<string, unknown>, errors: [] };
}

/** Проверяет id плагина; возвращает текст ошибки или `null`. */
export function validatePluginId(id: string): string | null {
  if (!id) return tr("Идентификатор плагина (id) не может быть пустым.");
  if (!PLUGIN_ID_RE.test(id)) {
    return tr("Некорректный id плагина «{0}»: допустимы строчные латинские буквы, цифры, дефис, подчёркивание и точка; первый символ — буква или цифра.", id);
  }
  return null;
}

/** Проверяет версию плагина; возвращает текст ошибки или `null`. */
export function validatePluginVersion(version: string): string | null {
  if (!VERSION_RE.test(version)) {
    return tr("Некорректная версия плагина «{0}»: ожидается формат вида 1.0.0.", version);
  }
  return null;
}
