/**
 * Платформенные хелперы (чистые функции, без DOM): шеринг, SAF-пути,
 * автоочистка буфера, back-жест, классификация свайпов и возможностей среды.
 */

import { isContentUri as isContentUriCanonical } from './contentUri';

export interface ShareInput {
  title?: string;
  text?: string;
  url?: string;
}

export interface ShareData {
  title: string;
  text: string;
}

/** Данные для системного шеринга (Web Share / Android intent). */
export function buildShareData(input: ShareInput): ShareData {
  const title = (input?.title ?? '').trim().slice(0, 200) || 'itsnotes';
  const text = (input?.text ?? '').trim().slice(0, 20000);
  const url = (input?.url ?? '').trim();
  const body = url && !text.includes(url) ? (text ? `${text}\n${url}` : url) : text;
  return { title, text: body };
}

/** Разбирает шеринг-пейлоад (объект или строку с текстом и возможно url). */
export function parseSharePayload(payload: unknown): ShareInput {
  if (typeof payload === 'string') {
    const lines = payload.replace(/\r\n?/g, '\n').split('\n');
    let url: string | undefined;
    const rest: string[] = [];
    for (const line of lines) {
      const t = line.trim();
      if (!url && /^https?:\/\/\S+$/i.test(t)) url = t;
      else rest.push(line);
    }
    const text = rest.join('\n').trim();
    return { ...(text ? { text } : {}), ...(url ? { url } : {}) };
  }
  if (payload && typeof payload === 'object') {
    const o = payload as Record<string, unknown>;
    const title = typeof o.title === 'string' ? o.title.trim() : '';
    const text = typeof o.text === 'string' ? o.text.trim() : '';
    const url = typeof o.url === 'string' ? o.url.trim() : '';
    return {
      ...(title ? { title } : {}),
      ...(text ? { text } : {}),
      ...(url ? { url } : {}),
    };
  }
  return {};
}

// ——— Нативные события Android-оболочки (MainActivity.java) ———

/** DOM-событие, которое шлёт MainActivity при ACTION_SEND (detail: { title?, text }). */
export const NATIVE_SHARE_EVENT = 'itsnotes:share';
/** DOM-событие жизненного цикла: detail { event: 'pause' | 'resume', at, awayMs }. */
export const NATIVE_LIFECYCLE_EVENT = 'itsnotes:lifecycle';

/**
 * Разбирает шаринг из Android: JSON-строку `window.itsnotesNative.takeShare()`
 * или `event.detail` события `itsnotes:share`. Пустой/битый пейлоад → null.
 */
export function parseNativeShare(payload: unknown): ShareInput | null {
  let value = payload;
  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw || raw === 'null') return null;
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = parseSharePayload(value);
  if (!parsed.text && !parsed.url) return null;
  return parsed;
}

export interface LifecycleEvent {
  event: 'pause' | 'resume';
  /** Момент события (мс epoch). */
  at: number;
  /** Сколько приложение было в фоне (для resume); 0 — неизвестно/сразу. */
  awayMs: number;
}

/** Разбирает detail события `itsnotes:lifecycle` из MainActivity. */
export function parseLifecycleEvent(detail: unknown): LifecycleEvent | null {
  if (!detail || typeof detail !== 'object') return null;
  const o = detail as Record<string, unknown>;
  if (o.event !== 'pause' && o.event !== 'resume') return null;
  const at = Number(o.at);
  const away = Number(o.awayMs);
  return {
    event: o.event,
    at: Number.isFinite(at) ? at : 0,
    awayMs: Number.isFinite(away) && away > 0 ? away : 0,
  };
}

// ——— SAF-пути и безопасная склейка ———

/**
 * Распознаёт content URI (с допуском пробелов по краям). Каноническая
 * проверка синтаксиса — в `contentUri.ts` (общая с safAdapter).
 */
export function isContentUri(path: string): boolean {
  return isContentUriCanonical((path ?? '').trim());
}

/** Нормализует путь vault: прямые слеши, без ведущего «/», «..» не уходит выше корня. */
export function normalizeVaultPath(path: string): string {
  const parts = (path ?? '').replace(/\\/g, '/').split('/');
  const stack: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') {
      if (stack.length) stack.pop();
      continue;
    }
    stack.push(p);
  }
  return stack.join('/');
}

/**
 * Склеивает корень vault и относительный путь, не выпуская наружу:
 * при попытке выхода «..» выше корня возвращает null.
 */
export function safeJoinVault(root: string, rel: string): string | null {
  const base = (root ?? '').replace(/\\/g, '/').replace(/\/+$/, '');
  const baseParts = base.split('/').filter((p) => p && p !== '.');
  const stack: string[] = [...baseParts];
  const relParts = (rel ?? '').replace(/\\/g, '/').split('/');
  for (const p of relParts) {
    if (!p || p === '.') continue;
    if (p === '..') {
      if (stack.length <= 1) return null; // выше корня выходить нельзя
      stack.pop();
      continue;
    }
    stack.push(p);
  }
  return stack.join('/');
}

// ——— Автоочистка буфера ———

/** Пора ли автоматически очистить буфер обмена (по умолчанию через 30 с). */
export function shouldAutoClearClipboard(
  copiedAt: number,
  now: number,
  delayMs: number = 30000,
): boolean {
  if (!Number.isFinite(copiedAt) || !Number.isFinite(now)) return false;
  if (copiedAt <= 0) return false;
  return now - copiedAt >= delayMs;
}

// ——— Back-жест ———

export interface BackStack {
  push(handler: () => void): () => void;
  pop(): boolean;
  current(): (() => void) | undefined;
  size(): number;
}

/** Стек обработчиков «Назад» (LIFO): pop вызывает последний добавленный. */
export function createBackStack(): BackStack {
  const handlers: (() => void)[] = [];
  return {
    push(handler) {
      if (typeof handler === 'function') handlers.push(handler);
      return () => {
        const i = handlers.lastIndexOf(handler);
        if (i >= 0) handlers.splice(i, 1);
      };
    },
    pop() {
      const h = handlers.pop();
      if (!h) return false;
      h();
      return true;
    },
    current() {
      return handlers[handlers.length - 1];
    },
    size() {
      return handlers.length;
    },
  };
}

// ——— Жесты и указатели ———

export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

export function classifySwipe(
  dx: number,
  dy: number,
  threshold: number = 40,
): SwipeDirection | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < threshold) return null;
  if (ax >= ay) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

export function isTouchDragStart(
  start: { x: number; y: number },
  current: { x: number; y: number },
  threshold: number = 6,
): boolean {
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  return Math.hypot(dx, dy) >= threshold;
}

export function canDragWithPointer(pointerType: string): boolean {
  return pointerType === 'mouse' || pointerType === 'touch' || pointerType === 'pen';
}

// ——— Возможности окружения ———

export interface PlatformEnv {
  navigator?: {
    share?: unknown;
    clipboard?: unknown;
    credentials?: unknown;
    serviceWorker?: unknown;
    userAgent?: string;
  };
  window?: {
    PublicKeyCredential?: unknown;
    showSaveFilePicker?: unknown;
    visualViewport?: unknown;
  };
  safeArea?: boolean;
}

export interface PlatformCapabilities {
  webShare: boolean;
  clipboard: boolean;
  webAuthn: boolean;
  serviceWorker: boolean;
  fileSystemAccess: boolean;
  safeArea: boolean;
}

export function detectCapabilities(env: PlatformEnv = {}): PlatformCapabilities {
  const nav = env.navigator ?? {};
  const win = env.window ?? {};
  return {
    webShare: typeof nav.share === 'function',
    clipboard: !!nav.clipboard,
    webAuthn: typeof win.PublicKeyCredential === 'function' || !!nav.credentials,
    serviceWorker: !!nav.serviceWorker,
    fileSystemAccess: typeof win.showSaveFilePicker === 'function',
    safeArea: !!env.safeArea || !!win.visualViewport,
  };
}
