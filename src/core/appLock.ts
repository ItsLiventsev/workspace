import { tr } from './i18n';
/**
 * App-lock: чистая логика блокировки приложения поверх `core/privacy.ts`
 * (без DOM и без таймеров — все расчёты по переданным timestamp).
 *
 * Состав:
 *  - конфиг блокировки (включена / таймаут бездействия / лимит попыток / хеши PIN);
 *  - состояние locked/unlocked, счётчик неудачных попыток и задержка (lockout);
 *  - проверка PIN через `hashPin`/`verifyPin`, тревожный PIN → panic-режим;
 *  - авто-блокировка по бездействию (`shouldAutoLock`/`applyAutoLock`);
 *  - panic-редактирование (`panicRedactPage`/`panicRedactText`) и политика panic;
 *  - шифрование заметки и бэкапа vault (обёртки `encryptText`/`encryptBackup`).
 */
import {
  activatePanic,
  createPanicPolicy,
  createPanicState,
  deactivatePanic,
  decryptBackup,
  decryptText,
  encryptBackup,
  encryptText,
  hashPin,
  isPanicActive,
  normalizeLockConfig,
  redactPage,
  redactText,
  verifyPin,
  type CryptoOptions,
  type LockConfig,
  type PanicPolicy,
  type PanicState,
} from './privacy';
import type { Page } from './types';

/** Ключ localStorage, под которым приложение хранит конфиг (сериализуется `serializeAppLockConfig`). */
export const APP_LOCK_STORAGE_KEY = 'itsnotes.applock';

export const DEFAULT_MAX_ATTEMPTS = 5;
export const MIN_MAX_ATTEMPTS = 1;
export const MAX_MAX_ATTEMPTS = 20;
/** Базовая задержка после исчерпания попыток (30 с), далее удваивается до 30 мин. */
export const LOCKOUT_BASE_MS = 30_000;
export const LOCKOUT_MAX_MS = 30 * 60_000;
export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 12;

const PIN_HASH_RE = /^pbkdf2\$sha256\$[1-9]\d*\$[^$]+\$[^$]+$/;

export interface AppLockConfig {
  /** Блокировка включена пользователем. */
  enabled: boolean;
  /** Таймаут бездействия до авто-блокировки (мс). */
  timeoutMs: number;
  /** Сколько неудачных попыток подряд допускается до задержки. */
  maxAttempts: number;
  /** Хеш PIN в формате `privacy.hashPin`; пустая строка — PIN не задан. */
  pinHash: string;
  /** Хеш тревожного PIN (необязательно): вход по нему включает panic-режим. */
  panicPinHash?: string;
  /** Разрешена ли биометрическая/WebAuthn-разблокировка (если доступна). */
  biometric: boolean;
}

export interface CreateLockOptions {
  timeoutMs?: number;
  maxAttempts?: number;
  biometric?: boolean;
  iterations?: number;
}

/** Проверяет, что строка похожа на хеш PIN из `privacy.hashPin`. */
export function isValidPinHash(hash: unknown): boolean {
  return typeof hash === 'string' && PIN_HASH_RE.test(hash.trim());
}

/** Есть ли у конфига действующий PIN. */
export function hasPin(config: AppLockConfig | null | undefined): boolean {
  return !!config && isValidPinHash(config.pinHash);
}

/** Есть ли тревожный PIN. */
export function hasPanicPin(config: AppLockConfig | null | undefined): boolean {
  return !!config && isValidPinHash(config.panicPinHash);
}

/** Блокировка реально настроена: включена и есть PIN. */
export function isLockConfigured(config: AppLockConfig | null | undefined): boolean {
  return !!config && config.enabled === true && hasPin(config);
}

/** Нормализует конфиг из любых данных (JSON/localStorage): границы, дефолты, валидность хешей. */
export function normalizeAppLockConfig(raw: unknown): AppLockConfig {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const timeoutRaw =
    typeof o.timeoutMs === 'number' || typeof o.timeoutMs === 'string' ? Number(o.timeoutMs) : undefined;
  const lock: LockConfig = normalizeLockConfig({
    enabled: o.enabled === true,
    timeoutMs: timeoutRaw,
  });
  const attemptsRaw = Number(o.maxAttempts);
  const maxAttempts =
    Number.isFinite(attemptsRaw) && attemptsRaw >= MIN_MAX_ATTEMPTS
      ? Math.min(Math.round(attemptsRaw), MAX_MAX_ATTEMPTS)
      : DEFAULT_MAX_ATTEMPTS;
  const pinHash = typeof o.pinHash === 'string' && isValidPinHash(o.pinHash) ? o.pinHash.trim() : '';
  const panicPinHash =
    typeof o.panicPinHash === 'string' && isValidPinHash(o.panicPinHash)
      ? o.panicPinHash.trim()
      : undefined;
  return {
    enabled: lock.enabled,
    timeoutMs: lock.timeoutMs,
    maxAttempts,
    pinHash,
    ...(panicPinHash ? { panicPinHash } : {}),
    biometric: o.biometric === true,
  };
}

/** Сериализует конфиг для localStorage (хеши PIN — единственное, что хранится). */
export function serializeAppLockConfig(config: AppLockConfig): string {
  return JSON.stringify(normalizeAppLockConfig(config));
}

/** Разбирает сохранённый конфиг; битый JSON/мусор → безопасные значения по умолчанию. */
export function parseAppLockConfig(raw: string | null | undefined): AppLockConfig {
  if (!raw) return normalizeAppLockConfig(undefined);
  try {
    return normalizeAppLockConfig(JSON.parse(raw));
  } catch {
    return normalizeAppLockConfig(undefined);
  }
}

// ——— Проверка формата PIN (для UI ввода) ———

/** Оставляет только цифры и ограничивает длину PIN. */
export function normalizePinInput(value: string): string {
  return (value ?? '').replace(/\D+/g, '').slice(0, PIN_MAX_LENGTH);
}

/** Текст ошибки для PIN формата 4–12 цифр или null, если PIN корректен. */
export function pinValidationError(pin: string): string | null {
  const p = (pin ?? '').trim();
  if (!p) return tr("Введите PIN");
  if (!/^\d+$/.test(p)) return tr("PIN должен состоять только из цифр");
  if (p.length < PIN_MIN_LENGTH) return tr("PIN должен быть не короче {0} цифр", PIN_MIN_LENGTH);
  if (p.length > PIN_MAX_LENGTH) return tr("PIN должен быть не длиннее {0} цифр", PIN_MAX_LENGTH);
  return null;
}

export function isValidPin(pin: string): boolean {
  return pinValidationError(pin) === null;
}

/** Создаёт конфиг с хешем PIN (PBKDF2 через `privacy.hashPin`). */
export async function createAppLockConfig(
  pin: string,
  opts: CreateLockOptions = {},
): Promise<AppLockConfig> {
  const error = pinValidationError(pin);
  if (error) throw new Error(error);
  const pinHash = await hashPin(pin.trim(), undefined, opts.iterations);
  return normalizeAppLockConfig({
    enabled: true,
    timeoutMs: opts.timeoutMs,
    maxAttempts: opts.maxAttempts,
    pinHash,
    biometric: opts.biometric === true,
  });
}

/**
 * Задаёт/меняет/убирает тревожный PIN.
 * Пустая строка убирает тревожный PIN; совпадение с основным PIN отклоняется.
 */
export async function setPanicPin(
  config: AppLockConfig,
  pin: string,
  iterations?: number,
): Promise<AppLockConfig> {
  const p = (pin ?? '').trim();
  if (!p) {
    return {
      enabled: config.enabled,
      timeoutMs: config.timeoutMs,
      maxAttempts: config.maxAttempts,
      pinHash: config.pinHash,
      biometric: config.biometric,
    };
  }
  const error = pinValidationError(p);
  if (error) throw new Error(error);
  if (hasPin(config) && (await verifyPin(p, config.pinHash))) {
    throw new Error(tr("Тревожный PIN не должен совпадать с основным"));
  }
  const panicPinHash = await hashPin(p, undefined, iterations);
  return { ...config, panicPinHash };
}

// ——— Состояние блокировки ———

export type LockStatus = 'unlocked' | 'locked';

export interface AppLockState {
  status: LockStatus;
  /** Неудачных попыток подряд с последнего успешного входа. */
  failedAttempts: number;
  /** До какого момента (мс epoch) действует задержка после исчерпания попыток; 0 — нет задержки. */
  lockedUntil: number;
  /** Момент последней активности пользователя (мс epoch) — от него считается бездействие. */
  lastActivityAt: number;
  /** Момент последней успешной разблокировки (мс epoch). */
  unlockedAt?: number;
  panic: PanicState;
}

export type UnlockFailReason = 'empty' | 'wrong' | 'locked-out' | 'no-pin' | 'error';

export interface UnlockSuccess {
  ok: true;
  state: AppLockState;
  /** Активен ли panic-режим после входа (вход по тревожному PIN). */
  panic: boolean;
}

export interface UnlockFailure {
  ok: false;
  state: AppLockState;
  reason: UnlockFailReason;
  /** Сколько попыток осталось до задержки. */
  attemptsLeft: number;
  /** Через сколько мс можно повторить (0 — сразу). */
  retryAfterMs: number;
}

export type UnlockResult = UnlockSuccess | UnlockFailure;

function safeNow(now: number): number {
  return Number.isFinite(now) ? now : Date.now();
}

export function createAppLockState(now: number = Date.now()): AppLockState {
  const t = safeNow(now);
  return {
    status: 'unlocked',
    failedAttempts: 0,
    lockedUntil: 0,
    lastActivityAt: t,
    panic: createPanicState(),
  };
}

export function isUnlocked(state: AppLockState | null | undefined): boolean {
  return !!state && state.status === 'unlocked';
}

/** Начальное состояние при запуске: заблокировано, если блокировка настроена. */
export function initialAppLockState(config: AppLockConfig, now: number = Date.now()): AppLockState {
  const state = createAppLockState(now);
  return isLockConfigured(config) ? lockApp(state, now) : state;
}

/** Заблокировать приложение (ручная блокировка / уход в фон). */
export function lockApp(state: AppLockState, now: number = Date.now()): AppLockState {
  return { ...state, status: 'locked', lastActivityAt: safeNow(now) };
}

/** Заблокировать при уходе в фон, если блокировка включена и настроена. */
export function lockOnBackground(
  state: AppLockState,
  config: AppLockConfig,
  now: number = Date.now(),
): AppLockState {
  if (!isLockConfigured(config)) return state;
  if (state.status !== 'unlocked') return state;
  return lockApp(state, now);
}

/** Успешное завершение разблокировки (PIN, биометрия): сброс попыток и отметка активности. */
export function completeUnlock(
  state: AppLockState,
  now: number = Date.now(),
  opts: { panic?: boolean } = {},
): AppLockState {
  const t = safeNow(now);
  const panic = opts.panic ? activatePanic(state.panic, new Date(t)) : state.panic;
  return {
    ...state,
    status: 'unlocked',
    failedAttempts: 0,
    lockedUntil: 0,
    lastActivityAt: t,
    unlockedAt: t,
    panic,
  };
}

/** Задержка после исчерпания лимита попыток: 30 с, 60 с, … до 30 мин. */
export function lockoutDelayMs(
  failedAttempts: number,
  maxAttempts: number = DEFAULT_MAX_ATTEMPTS,
): number {
  const n = Math.floor(Number(failedAttempts));
  const rawMax = Math.floor(Number(maxAttempts));
  const max = Number.isFinite(rawMax) && rawMax >= MIN_MAX_ATTEMPTS ? rawMax : DEFAULT_MAX_ATTEMPTS;
  if (!Number.isFinite(n) || n < max) return 0;
  const step = Math.min(n - max, 10);
  return Math.min(LOCKOUT_MAX_MS, LOCKOUT_BASE_MS * Math.pow(2, step));
}

export function attemptsLeft(config: AppLockConfig, state: AppLockState): number {
  const max = Math.max(MIN_MAX_ATTEMPTS, Math.floor(Number(config.maxAttempts)) || DEFAULT_MAX_ATTEMPTS);
  return Math.max(0, max - Math.max(0, state.failedAttempts));
}

/** Сколько миллисекунд ещё действует задержка после неудачных попыток. */
export function lockoutRemainingMs(state: AppLockState, now: number = Date.now()): number {
  const until = Number.isFinite(state.lockedUntil) ? state.lockedUntil : 0;
  const t = safeNow(now);
  return until > t ? until - t : 0;
}

export function isLockedOut(state: AppLockState, now: number = Date.now()): boolean {
  return lockoutRemainingMs(state, now) > 0;
}

/**
 * Проверка PIN при разблокировке.
 * Порядок: задержка после попыток → пустой PIN → отсутствие PIN → тревожный PIN → основной PIN.
 * Вход по тревожному PIN открывает приложение с активным panic-режимом.
 */
export async function unlockWithPin(
  state: AppLockState,
  config: AppLockConfig,
  pin: string,
  now: number = Date.now(),
): Promise<UnlockResult> {
  const t = safeNow(now);
  const remaining = lockoutRemainingMs(state, t);
  if (remaining > 0) {
    return { ok: false, state, reason: 'locked-out', attemptsLeft: 0, retryAfterMs: remaining };
  }
  const p = (pin ?? '').trim();
  if (!p) {
    return {
      ok: false,
      state,
      reason: 'empty',
      attemptsLeft: attemptsLeft(config, state),
      retryAfterMs: 0,
    };
  }
  if (!hasPin(config)) {
    return { ok: false, state, reason: 'no-pin', attemptsLeft: 0, retryAfterMs: 0 };
  }

  try {
    if (hasPanicPin(config) && (await verifyPin(p, config.panicPinHash as string))) {
      const next = completeUnlock(state, t, { panic: true });
      return { ok: true, state: next, panic: true };
    }
    if (await verifyPin(p, config.pinHash)) {
      const next = completeUnlock(state, t);
      return { ok: true, state: next, panic: isPanicMode(next) };
    }
  } catch {
    return {
      ok: false,
      state,
      reason: 'error',
      attemptsLeft: attemptsLeft(config, state),
      retryAfterMs: 0,
    };
  }

  const failedAttempts = state.failedAttempts + 1;
  const rawMax = Math.floor(Number(config.maxAttempts));
  const max = Number.isFinite(rawMax) && rawMax >= MIN_MAX_ATTEMPTS ? rawMax : DEFAULT_MAX_ATTEMPTS;
  const delay = lockoutDelayMs(failedAttempts, max);
  const next: AppLockState = {
    ...state,
    status: 'locked',
    failedAttempts,
    lockedUntil: delay > 0 ? t + delay : 0,
  };
  return {
    ok: false,
    state: next,
    reason: 'wrong',
    attemptsLeft: Math.max(0, max - failedAttempts),
    retryAfterMs: delay,
  };
}

// ——— Авто-блокировка по бездействию (чистый расчёт по timestamp) ———

/** Отметить активность пользователя (не отодвигает время назад). */
export function recordActivity(state: AppLockState, now: number = Date.now()): AppLockState {
  const t = safeNow(now);
  if (state.status !== 'unlocked') return state;
  if (t <= state.lastActivityAt) return state;
  return { ...state, lastActivityAt: t };
}

/** Момент авто-блокировки (lastActivityAt + timeoutMs) или null, если блокировка неактивна. */
export function autoLockDeadline(state: AppLockState, config: AppLockConfig): number | null {
  if (!config.enabled || state.status !== 'unlocked') return null;
  if (!Number.isFinite(config.timeoutMs) || config.timeoutMs <= 0) return null;
  return state.lastActivityAt + config.timeoutMs;
}

/** Пора ли заблокировать приложение по бездействию. */
export function shouldAutoLock(
  state: AppLockState,
  config: AppLockConfig,
  now: number = Date.now(),
): boolean {
  if (!config.enabled || state.status !== 'unlocked') return false;
  if (!Number.isFinite(config.timeoutMs) || config.timeoutMs <= 0) return false;
  const t = Number(now);
  if (!Number.isFinite(t)) return false;
  return t - state.lastActivityAt >= config.timeoutMs;
}

/** Возвращает заблокированное состояние, если таймаут бездействия истёк, иначе исходное. */
export function applyAutoLock(
  state: AppLockState,
  config: AppLockConfig,
  now: number = Date.now(),
): AppLockState {
  return shouldAutoLock(state, config, now) ? lockApp(state, now) : state;
}

// ——— Тревожный режим (panic) ———

export function isPanicMode(state: AppLockState | null | undefined): boolean {
  return !!state && isPanicActive(state.panic);
}

/** Включить panic-режим и заблокировать приложение (маскировка/дурес). */
export function activatePanicMode(state: AppLockState, now: number = Date.now()): AppLockState {
  const t = safeNow(now);
  return {
    ...state,
    status: 'locked',
    panic: activatePanic(state.panic, new Date(t)),
  };
}

export function deactivatePanicMode(state: AppLockState): AppLockState {
  return { ...state, panic: deactivatePanic(state.panic) };
}

/** Скрывает текст, пока активен panic-режим. */
export function panicRedactText(text: string, state: AppLockState | null | undefined): string {
  return isPanicMode(state) ? redactText(text) : (text ?? '');
}

/** Обезличивает страницу, пока активен panic-режим (иначе возвращает как есть). */
export function panicRedactPage(page: Page, state: AppLockState | null | undefined): Page {
  return isPanicMode(state) ? redactPage(page) : page;
}

/** Действующая политика приватности: при panic — полный набор, иначе всё выключено. */
export function effectivePanicPolicy(state: AppLockState | null | undefined): PanicPolicy {
  if (!isPanicMode(state)) {
    return createPanicPolicy({
      hidePreviews: false,
      clearClipboard: false,
      lockApp: false,
      blockNetwork: false,
    });
  }
  return createPanicPolicy();
}

// ——— Шифрование заметки и бэкапа (обёртки privacy) ———

/** Похоже ли значение на шифрованный конверт `itsenc1.…`. */
export function isEncryptedText(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.trim().startsWith('itsenc1.');
}

interface PageEnvelopeV1 {
  v: 1;
  kind: 'itsnotes-note';
  page: Page;
}

/** Шифрует страницу целиком (JSON) парольной фразой → конверт `itsenc1.…`. */
export async function encryptPage(
  page: Page,
  passphrase: string,
  opts: CryptoOptions = {},
): Promise<string> {
  const body: PageEnvelopeV1 = { v: 1, kind: 'itsnotes-note', page };
  return encryptText(JSON.stringify(body), passphrase, opts);
}

/** Расшифровывает страницу, созданную `encryptPage`; проверяет структуру страницы. */
export async function decryptPage(envelope: string, passphrase: string): Promise<Page> {
  const plain = await decryptText(envelope, passphrase);
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain);
  } catch {
    throw new Error(tr("Повреждённая заметка"));
  }
  const env = parsed as { v?: unknown; kind?: unknown; page?: unknown } | null;
  if (
    !env ||
    typeof env !== 'object' ||
    env.v !== 1 ||
    env.kind !== 'itsnotes-note' ||
    !env.page ||
    typeof env.page !== 'object' ||
    Array.isArray(env.page)
  ) {
    throw new Error(tr("Повреждённая заметка"));
  }
  const page = env.page as Partial<Page>;
  if (
    typeof page.id !== 'string' ||
    typeof page.title !== 'string' ||
    !Array.isArray(page.blocks) ||
    !Array.isArray(page.tags)
  ) {
    throw new Error(tr("Повреждённая заметка"));
  }
  return page as Page;
}

/** Шифрует бэкап vault (набор файлов) в один конверт `itsenc1.…`. */
export async function encryptVaultBackup(
  files: Record<string, string>,
  passphrase: string,
  opts: CryptoOptions = {},
): Promise<string> {
  return encryptBackup(files, passphrase, opts);
}

/** Расшифровывает бэкап vault, созданный `encryptVaultBackup`. */
export async function decryptVaultBackup(
  envelope: string,
  passphrase: string,
): Promise<Record<string, string>> {
  return decryptBackup(envelope, passphrase);
}
