import { tr } from './i18n';
/**
 * P2-20 (core): E2EE для облачных файлов.
 *
 * WebCrypto: PBKDF2-HMAC-SHA256 → AES-256-GCM (`globalThis.crypto.subtle`).
 * Формат конверта самодостаточен (`itse2ee1.<base64(JSON)>`): версия, KDF,
 * итерации, соль, IV, шифротекст и контекст. Целостность обеспечивается
 * AES-GCM-тегом и AAD, связывающим версию/тип/KDF/итерации/контекст:
 * подмена заголовка или контекста приводит к ошибке расшифровки.
 *
 * Дополнительно:
 * - `encryptName` / `decryptName` — детерминированное шифрование имён файлов
 *   (IV выводится из SHA-256 имени, ключ — общий мастер-ключ);
 * - `buildManifest` / `encryptManifest` / `decryptManifest` — шифрованный
 *   манифест хранилища с зашифрованными именами;
 * - `parseE2eeEnvelope` / `isEncryptedEnvelope` — проверка формата и версии.
 *
 * KDF переиспользует `deriveKey` из core/noteCrypto.ts (без его изменения).
 */

import { deriveKey as deriveNoteKey } from './noteCrypto';

/** Префикс сериализованного конверта. */
export const E2EE_PREFIX = 'itse2ee1.';
/** Идентификатор формата внутри JSON. */
export const E2EE_FORMAT = 'itse2ee1';
/** Версия формата. */
export const E2EE_VERSION = 1;
/** Идентификатор KDF. */
export const E2EE_KDF = 'PBKDF2-SHA256';
/** Итераций PBKDF2 по умолчанию. */
export const E2EE_DEFAULT_ITERATIONS = 200_000;
/** Максимум итераций (защита от подмены в конверте). */
export const E2EE_MAX_ITERATIONS = 10_000_000;
export const E2EE_SALT_BYTES = 16;
export const E2EE_IV_BYTES = 12;

export type E2eeEnvelopeKind = 'file' | 'manifest';

/** Заголовок и шифротекст конверта (бинарные поля — base64). */
export interface E2eeEnvelope {
  fmt: 'itse2ee1';
  v: 1;
  kind: E2eeEnvelopeKind;
  kdf: 'PBKDF2-SHA256';
  iter: number;
  salt: string;
  iv: string;
  ct: string;
  /** Контекст (например, путь или назначение), участвует в AAD. */
  ctx?: string;
}

export interface E2eeEncryptOptions {
  iterations?: number;
  /** Соль KDF (по умолчанию случайные 16 байт). */
  salt?: Uint8Array;
  /** IV AES-GCM (по умолчанию случайные 12 байт). */
  iv?: Uint8Array;
  /** Контекст для AAD (необязательно; для манифеста по умолчанию 'manifest'). */
  context?: string;
}

function encoder(): TextEncoder {
  return new TextEncoder();
}

function decoder(): TextDecoder {
  return new TextDecoder();
}

function subtle(): SubtleCrypto {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c || !c.subtle) throw new Error(tr("WebCrypto недоступен"));
  return c.subtle;
}

function randomBytes(n: number): Uint8Array {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error(tr("WebCrypto недоступен"));
  const out = new Uint8Array(n);
  c.getRandomValues(out);
  return out;
}

/** Байты → base64. */
export function encodeBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/** base64 → байты; неверный ввод даёт ошибку «Повреждённый шифрованный файл». */
export function decodeBase64(b64: string): Uint8Array {
  const clean = (b64 ?? '').replace(/\s+/g, '');
  if (!clean || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 !== 0) {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  let bin: string;
  try {
    bin = atob(clean);
  } catch {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64Url(bytes: Uint8Array): string {
  return encodeBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlToBytes(token: string): Uint8Array {
  const clean = (token ?? '').trim();
  if (!clean || !/^[A-Za-z0-9_-]+$/.test(clean)) {
    throw new Error(tr("Повреждённое зашифрованное имя"));
  }
  const padded = clean.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((clean.length + 3) % 4);
  let bin: string;
  try {
    bin = atob(padded);
  } catch {
    throw new Error(tr("Повреждённое зашифрованное имя"));
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function normalizeIterations(value: unknown): number {
  const n = Number(value);
  if (
    !Number.isFinite(n) ||
    !Number.isInteger(n) ||
    n < 1 ||
    n > E2EE_MAX_ITERATIONS
  ) {
    throw new Error(tr("Некорректное число итераций KDF"));
  }
  return n;
}

function assertPassphrase(passphrase: string): string {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error(tr("Нужна парольная фраза"));
  }
  return passphrase;
}

function assertBytes(value: unknown, name: string): Uint8Array {
  if (!(value instanceof Uint8Array) || value.length === 0) {
    throw new Error(tr("Некорректные параметры шифрования: {0}", name));
  }
  return value;
}

/** Генерирует случайную соль (по умолчанию 16 байт). */
export function generateSalt(length: number = E2EE_SALT_BYTES): Uint8Array {
  const n = Number.isFinite(length) && length > 0 ? Math.floor(length) : E2EE_SALT_BYTES;
  return randomBytes(n);
}

/** Генерирует случайный IV (по умолчанию 12 байт). */
export function generateIv(length: number = E2EE_IV_BYTES): Uint8Array {
  const n = Number.isFinite(length) && length > 0 ? Math.floor(length) : E2EE_IV_BYTES;
  return randomBytes(n);
}

/**
 * Выводит AES-256-GCM ключ из парольной фразы и соли через PBKDF2-HMAC-SHA256
 * (делегирует в core/noteCrypto.ts, не меняя его). Ключ неизвлекаемый.
 */
export async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = E2EE_DEFAULT_ITERATIONS,
): Promise<CryptoKey> {
  const pass = assertPassphrase(passphrase);
  const s = assertBytes(salt, 'salt');
  const iter = normalizeIterations(iterations);
  return deriveNoteKey(pass, s, iter);
}

/** AAD, связывающий версию формата, тип, KDF, итерации и контекст. */
function buildAad(kind: E2eeEnvelopeKind, iterations: number, context: string): Uint8Array {
  return encoder().encode(
    `${E2EE_FORMAT}|v${E2EE_VERSION}|${kind}|${E2EE_KDF}|${iterations}|${context}`,
  );
}

function assertKind(kind: E2eeEnvelopeKind): E2eeEnvelopeKind {
  if (kind !== 'file' && kind !== 'manifest') {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  return kind;
}

async function sealBytes(
  data: Uint8Array,
  passphrase: string,
  kind: E2eeEnvelopeKind,
  opts: E2eeEncryptOptions,
  defaultContext: string,
): Promise<string> {
  const pass = assertPassphrase(passphrase);
  if (!(data instanceof Uint8Array)) throw new Error(tr("Данные должны быть байтами"));
  const iterations =
    opts.iterations === undefined ? E2EE_DEFAULT_ITERATIONS : normalizeIterations(opts.iterations);
  const salt =
    opts.salt === undefined ? randomBytes(E2EE_SALT_BYTES) : new Uint8Array(assertBytes(opts.salt, 'salt'));
  const iv =
    opts.iv === undefined ? randomBytes(E2EE_IV_BYTES) : new Uint8Array(assertBytes(opts.iv, 'iv'));
  const context = opts.context ?? defaultContext;
  const key = await deriveKey(pass, salt, iterations);
  let ct: ArrayBuffer;
  try {
    ct = await subtle().encrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: buildAad(kind, iterations, context) as unknown as BufferSource,
      },
      key,
      data as unknown as BufferSource,
    );
  } catch {
    throw new Error(tr("Не удалось зашифровать файл"));
  }
  const env: E2eeEnvelope = {
    fmt: E2EE_FORMAT,
    v: E2EE_VERSION,
    kind,
    kdf: E2EE_KDF,
    iter: iterations,
    salt: encodeBase64(salt),
    iv: encodeBase64(iv),
    ct: encodeBase64(new Uint8Array(ct)),
    ...(context !== '' ? { ctx: context } : {}),
  };
  return E2EE_PREFIX + encodeBase64(encoder().encode(JSON.stringify(env)));
}

/** Шифрует произвольные байты (файл) парольной фразой → строка конверта. */
export async function encryptFile(
  data: Uint8Array,
  passphrase: string,
  opts: E2eeEncryptOptions = {},
): Promise<string> {
  return sealBytes(data, passphrase, 'file', opts, '');
}

/** Расшифровывает файл из строки конверта; возвращает байты. */
export async function decryptFile(serialized: string, passphrase: string): Promise<Uint8Array> {
  const pass = assertPassphrase(passphrase);
  const { env, iterations, salt, iv, ct } = parseEnvelopeWithBytes(serialized);
  if (env.kind !== 'file') throw new Error(tr("Неверный тип шифрованного конверта"));
  let key: CryptoKey;
  try {
    key = await deriveKey(pass, salt, iterations);
  } catch {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  try {
    const pt = await subtle().decrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: buildAad('file', iterations, env.ctx ?? '') as unknown as BufferSource,
      },
      key,
      ct as unknown as BufferSource,
    );
    return new Uint8Array(pt);
  } catch {
    throw new Error(tr("Не удалось расшифровать: неверный пароль или повреждённые данные"));
  }
}

/** Удобная обёртка: шифрует строку (UTF-8) как файл. */
export async function encryptText(
  text: string,
  passphrase: string,
  opts: E2eeEncryptOptions = {},
): Promise<string> {
  if (typeof text !== 'string') throw new Error(tr("Текст должен быть строкой"));
  return encryptFile(encoder().encode(text), passphrase, opts);
}

/** Удобная обёртка: расшифровывает файл в строку UTF-8. */
export async function decryptText(serialized: string, passphrase: string): Promise<string> {
  return decoder().decode(await decryptFile(serialized, passphrase));
}

/** Разбирает и валидирует конверт (формат, версия, KDF, поля). */
export function parseE2eeEnvelope(serialized: string): E2eeEnvelope {
  return parseEnvelopeWithBytes(serialized).env;
}

function parseEnvelopeWithBytes(serialized: string): {
  env: E2eeEnvelope;
  iterations: number;
  salt: Uint8Array;
  iv: Uint8Array;
  ct: Uint8Array;
} {
  const raw = (serialized ?? '').trim();
  if (!raw.startsWith(E2EE_PREFIX)) {
    throw new Error(tr("Неверный формат шифрованного файла"));
  }
  let parsed: unknown;
  try {
    const json = decoder().decode(decodeBase64(raw.slice(E2EE_PREFIX.length)));
    parsed = JSON.parse(json);
  } catch {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  const p = parsed as Partial<E2eeEnvelope>;
  if (p.v !== E2EE_VERSION || p.fmt !== E2EE_FORMAT) {
    throw new Error(tr("Неподдерживаемая версия шифрованного файла"));
  }
  if (p.kdf !== E2EE_KDF) {
    throw new Error(tr("Неподдерживаемый KDF шифрованного файла"));
  }
  if (
    typeof p.iter !== 'number' ||
    !Number.isInteger(p.iter) ||
    p.iter < 1 ||
    p.iter > E2EE_MAX_ITERATIONS
  ) {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  if (typeof p.salt !== 'string' || typeof p.iv !== 'string' || typeof p.ct !== 'string') {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  if (p.ctx !== undefined && typeof p.ctx !== 'string') {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  if (p.kind !== 'file' && p.kind !== 'manifest') {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  const env: E2eeEnvelope = {
    fmt: E2EE_FORMAT,
    v: E2EE_VERSION,
    kind: p.kind,
    kdf: E2EE_KDF,
    iter: p.iter,
    salt: p.salt,
    iv: p.iv,
    ct: p.ct,
    ...(p.ctx !== undefined ? { ctx: p.ctx } : {}),
  };
  let salt: Uint8Array;
  let iv: Uint8Array;
  let ct: Uint8Array;
  try {
    salt = decodeBase64(env.salt);
    iv = decodeBase64(env.iv);
    ct = decodeBase64(env.ct);
  } catch {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  if (salt.length === 0 || iv.length === 0 || ct.length === 0) {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  return { env, iterations: env.iter, salt, iv, ct };
}

/** Быстрая проверка: строка является конвертом itse2ee1 (без расшифровки). */
export function isEncryptedEnvelope(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (!value.trim().startsWith(E2EE_PREFIX)) return false;
  try {
    parseE2eeEnvelope(value);
    return true;
  } catch {
    return false;
  }
}

// ——— Шифрование имён и манифеста ———

/** Запись манифеста хранилища (имя файла зашифровано). */
export interface ManifestEntry {
  id: string;
  /** Детерминированно зашифрованное имя (токен `n1.<iv>.<ct>`). */
  encryptedName: string;
  size: number;
  hash?: string;
  modifiedAt?: string;
  asset?: boolean;
}

export interface VaultManifest {
  v: 1;
  createdAt?: string;
  entries: ManifestEntry[];
}

export interface ManifestEntryInput {
  path: string;
  size?: number;
  hash?: string;
  modifiedAt?: string;
  asset?: boolean;
}

const NAME_TOKEN_PREFIX = 'n1.';
const NAME_AAD = 'itse2ee1|name|v1';

function stableHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/**
 * Детерминированно шифрует имя файла общим мастер-ключом.
 * IV = первые 12 байт SHA-256(`itse2ee1:name:<имя>`), поэтому одинаковые
 * ключ и имя всегда дают одинаковый токен `n1.<base64url(iv)>.<base64url(ct)>`.
 */
export async function encryptName(name: string, key: CryptoKey): Promise<string> {
  if (typeof name !== 'string' || name.length === 0) throw new Error(tr("Пустое имя файла"));
  const digest = new Uint8Array(await subtle().digest('SHA-256', encoder().encode(`itse2ee1:name:${name}`)));
  const iv = digest.subarray(0, E2EE_IV_BYTES);
  let ct: ArrayBuffer;
  try {
    ct = await subtle().encrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: encoder().encode(NAME_AAD) as unknown as BufferSource,
      },
      key,
      encoder().encode(name) as unknown as BufferSource,
    );
  } catch {
    throw new Error(tr("Не удалось зашифровать имя файла"));
  }
  return `${NAME_TOKEN_PREFIX}${bytesToB64Url(iv)}.${bytesToB64Url(new Uint8Array(ct))}`;
}

/** Расшифровывает имя, полученное `encryptName`. Неверный ключ/токен → ошибка. */
export async function decryptName(token: string, key: CryptoKey): Promise<string> {
  const raw = (token ?? '').trim();
  if (!raw.startsWith(NAME_TOKEN_PREFIX)) {
    throw new Error(tr("Неверный формат зашифрованного имени"));
  }
  const parts = raw.slice(NAME_TOKEN_PREFIX.length).split('.');
  if (parts.length !== 2) throw new Error(tr("Повреждённое зашифрованное имя"));
  let iv: Uint8Array;
  let ct: Uint8Array;
  try {
    iv = b64UrlToBytes(parts[0] ?? '');
    ct = b64UrlToBytes(parts[1] ?? '');
  } catch {
    throw new Error(tr("Повреждённое зашифрованное имя"));
  }
  if (iv.length === 0 || ct.length === 0) throw new Error(tr("Повреждённое зашифрованное имя"));
  try {
    const pt = await subtle().decrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: encoder().encode(NAME_AAD) as unknown as BufferSource,
      },
      key,
      ct as unknown as BufferSource,
    );
    return decoder().decode(new Uint8Array(pt));
  } catch {
    throw new Error(tr("Не удалось расшифровать имя файла"));
  }
}

/**
 * Строит манифест хранилища: шифрует имена файлов детерминированно,
 * проставляет стабильные id (`m<hash пути>`).
 */
export async function buildManifest(
  files: ManifestEntryInput[],
  key: CryptoKey,
  opts: { createdAt?: string } = {},
): Promise<VaultManifest> {
  const entries: ManifestEntry[] = [];
  const seen = new Set<string>();
  for (const file of files ?? []) {
    const path = (file?.path ?? '').trim();
    if (!path) throw new Error(tr("Пустое имя файла в манифесте"));
    if (seen.has(path)) throw new Error(tr("Дублирующийся путь в манифесте: {0}", path));
    seen.add(path);
    const size =
      typeof file.size === 'number' && Number.isFinite(file.size) && file.size >= 0
        ? Math.floor(file.size)
        : 0;
    entries.push({
      id: `m${stableHash(path)}`,
      encryptedName: await encryptName(path, key),
      size,
      ...(file.hash !== undefined ? { hash: file.hash } : {}),
      ...(file.modifiedAt !== undefined ? { modifiedAt: file.modifiedAt } : {}),
      ...(file.asset ? { asset: true } : {}),
    });
  }
  return {
    v: 1,
    ...(opts.createdAt !== undefined ? { createdAt: opts.createdAt } : {}),
    entries,
  };
}

/** Шифрует манифест (JSON) парольной фразой → конверт вида `manifest`. */
export async function encryptManifest(
  manifest: VaultManifest,
  passphrase: string,
  opts: E2eeEncryptOptions = {},
): Promise<string> {
  const normalized = normalizeManifest(manifest);
  const json = JSON.stringify(normalized);
  return sealBytes(
    encoder().encode(json),
    passphrase,
    'manifest',
    { ...opts, context: opts.context ?? 'manifest' },
    'manifest',
  );
}

/** Расшифровывает и валидирует манифест. Неверный пароль/данные → ошибка. */
export async function decryptManifest(
  serialized: string,
  passphrase: string,
): Promise<VaultManifest> {
  const pass = assertPassphrase(passphrase);
  const { env, iterations, salt, iv, ct } = parseEnvelopeWithBytes(serialized);
  if (env.kind !== 'manifest') throw new Error(tr("Неверный тип шифрованного конверта"));
  let key: CryptoKey;
  try {
    key = await deriveKey(pass, salt, iterations);
  } catch {
    throw new Error(tr("Повреждённый шифрованный файл"));
  }
  let plain: string;
  try {
    const pt = await subtle().decrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: buildAad('manifest', iterations, env.ctx ?? 'manifest') as unknown as BufferSource,
      },
      key,
      ct as unknown as BufferSource,
    );
    plain = decoder().decode(new Uint8Array(pt));
  } catch {
    throw new Error(tr("Не удалось расшифровать: неверный пароль или повреждённые данные"));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain);
  } catch {
    throw new Error(tr("Повреждённый манифест"));
  }
  return normalizeManifest(parsed);
}

function normalizeManifest(value: unknown): VaultManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(tr("Повреждённый манифест"));
  }
  const m = value as Partial<VaultManifest>;
  if (m.v !== 1 || !Array.isArray(m.entries)) {
    throw new Error(tr("Повреждённый манифест"));
  }
  if (m.createdAt !== undefined && typeof m.createdAt !== 'string') {
    throw new Error(tr("Повреждённый манифест"));
  }
  const entries: ManifestEntry[] = [];
  for (const raw of m.entries) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(tr("Повреждённый манифест"));
    }
    const e = raw as Partial<ManifestEntry>;
    if (
      typeof e.id !== 'string' ||
      typeof e.encryptedName !== 'string' ||
      typeof e.size !== 'number' ||
      !Number.isFinite(e.size) ||
      e.size < 0
    ) {
      throw new Error(tr("Повреждённый манифест"));
    }
    if (e.hash !== undefined && typeof e.hash !== 'string') {
      throw new Error(tr("Повреждённый манифест"));
    }
    if (e.modifiedAt !== undefined && typeof e.modifiedAt !== 'string') {
      throw new Error(tr("Повреждённый манифест"));
    }
    if (e.asset !== undefined && typeof e.asset !== 'boolean') {
      throw new Error(tr("Повреждённый манифест"));
    }
    entries.push({
      id: e.id,
      encryptedName: e.encryptedName,
      size: Math.floor(e.size),
      ...(e.hash !== undefined ? { hash: e.hash } : {}),
      ...(e.modifiedAt !== undefined ? { modifiedAt: e.modifiedAt } : {}),
      ...(e.asset !== undefined ? { asset: e.asset } : {}),
    });
  }
  return {
    v: 1,
    ...(m.createdAt !== undefined ? { createdAt: m.createdAt } : {}),
    entries,
  };
}
