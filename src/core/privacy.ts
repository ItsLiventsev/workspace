import { tr } from './i18n';
import type { Page } from './types';

const ENC_PREFIX = 'itsenc1.';
const DEFAULT_ITER = 100_000;

function enc(): TextEncoder {
  return new TextEncoder();
}
function dec(): TextDecoder {
  return new TextDecoder();
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64url(bytes: Uint8Array): string {
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomBytes(n: number): Uint8Array {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error(tr("WebCrypto недоступен"));
  const out = new Uint8Array(n);
  c.getRandomValues(out);
  return out;
}

function subtle(): SubtleCrypto {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c || !c.subtle) throw new Error(tr("WebCrypto недоступен"));
  return c.subtle;
}

export interface CryptoOptions {
  iterations?: number;
  salt?: Uint8Array;
  iv?: Uint8Array;
}

async function deriveBits(pass: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await subtle().importKey('raw', enc().encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    key,
    256,
  );
  return new Uint8Array(bits);
}

async function deriveAesKey(pass: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const raw = await deriveBits(pass, salt, iterations);
  return subtle().importKey('raw', raw as unknown as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

// ——— PIN приложения (app-lock) ———

export interface LockConfig {
  enabled: boolean;
  timeoutMs: number;
}

export function normalizeLockConfig(raw: Partial<LockConfig> | null | undefined): LockConfig {
  const timeout = Number(raw?.timeoutMs);
  const def = 5 * 60 * 1000;
  return {
    enabled: !!raw?.enabled,
    timeoutMs:
      Number.isFinite(timeout) && timeout > 0
        ? Math.min(Math.max(Math.round(timeout), 15_000), 24 * 60 * 60 * 1000)
        : def,
  };
}

/** Хеш PIN: PBKDF2-HMAC-SHA256 в формате `pbkdf2$sha256$<iter>$<salt>$<hash>`. */
export async function hashPin(
  pin: string,
  salt: Uint8Array = randomBytes(16),
  iterations: number = DEFAULT_ITER,
): Promise<string> {
  const p = (pin ?? '').trim();
  if (!p) throw new Error(tr("PIN не может быть пустым"));
  const hash = await deriveBits(p, salt, iterations);
  return `pbkdf2$sha256$${iterations}$${bytesToB64(salt)}$${bytesToB64(hash)}`;
}

/** Проверяет PIN по сохранённому хешу (сравнение без утечки по времени). */
export async function verifyPin(pin: string, storedHash: string): Promise<boolean> {
  const parts = (storedHash ?? '').split('$');
  if (parts.length !== 5 || parts[0] !== 'pbkdf2' || parts[1] !== 'sha256') return false;
  const iterations = Number(parts[2]);
  if (!Number.isFinite(iterations) || iterations <= 0) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = b64ToBytes(parts[3]);
    expected = b64ToBytes(parts[4]);
  } catch {
    return false;
  }
  try {
    const raw = await deriveBits((pin ?? '').trim(), salt, iterations);
    if (raw.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < raw.length; i++) diff |= raw[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

// ——— Шифрование текста и бэкапа ———

interface EnvelopeV1 {
  v: 1;
  it: number;
  salt: string;
  iv: string;
  ct: string;
}

/** Шифрует строку паролем (PBKDF2 + AES-GCM) → конверт `itsenc1.<base64>`. */
export async function encryptText(
  plain: string,
  passphrase: string,
  opts: CryptoOptions = {},
): Promise<string> {
  if (!passphrase) throw new Error(tr("Нужна парольная фраза"));
  const iterations = opts.iterations ?? DEFAULT_ITER;
  const salt = opts.salt ?? randomBytes(16);
  const iv = opts.iv ?? randomBytes(12);
  const key = await deriveAesKey(passphrase, salt, iterations);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    enc().encode(plain ?? ''),
  );
  const env: EnvelopeV1 = {
    v: 1,
    it: iterations,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ct: bytesToB64(new Uint8Array(ct)),
  };
  return ENC_PREFIX + bytesToB64(enc().encode(JSON.stringify(env)));
}

/** Расшифровывает конверт `itsenc1.…`; неверный пароль/битые данные → ошибка. */
export async function decryptText(envelope: string, passphrase: string): Promise<string> {
  const raw = (envelope ?? '').trim();
  if (!raw.startsWith(ENC_PREFIX)) throw new Error(tr("Неверный формат шифрованного текста"));
  let env: EnvelopeV1;
  try {
    env = JSON.parse(dec().decode(b64ToBytes(raw.slice(ENC_PREFIX.length)))) as EnvelopeV1;
  } catch {
    throw new Error(tr("Повреждённый шифрованный текст"));
  }
  if (!env || env.v !== 1 || typeof env.ct !== 'string' || typeof env.salt !== 'string' || typeof env.iv !== 'string') {
    throw new Error(tr("Повреждённый шифрованный текст"));
  }
  const iterations = Number(env.it);
  if (!Number.isFinite(iterations) || iterations <= 0) throw new Error(tr("Повреждённый шифрованный текст"));
  let key: CryptoKey;
  try {
    const salt = b64ToBytes(env.salt);
    const iv = b64ToBytes(env.iv);
    const ct = b64ToBytes(env.ct);
    key = await deriveAesKey(passphrase, salt, iterations);
    const pt = await subtle().decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ct as unknown as BufferSource,
    );
    return dec().decode(new Uint8Array(pt));
  } catch {
    throw new Error(tr("Не удалось расшифровать: неверный пароль или повреждённые данные"));
  }
}

/** Шифрует бэкап (набор файлов vault) в один конверт. */
export async function encryptBackup(
  files: Record<string, string>,
  passphrase: string,
  opts: CryptoOptions = {},
): Promise<string> {
  return encryptText(JSON.stringify({ v: 1, files: files ?? {} }), passphrase, opts);
}

/** Расшифровывает бэкап, созданный `encryptBackup`. */
export async function decryptBackup(
  envelope: string,
  passphrase: string,
): Promise<Record<string, string>> {
  const plain = await decryptText(envelope, passphrase);
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain);
  } catch {
    throw new Error(tr("Повреждённый бэкап"));
  }
  const files = (parsed as { files?: unknown })?.files;
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    throw new Error(tr("Повреждённый бэкап"));
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(files as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

// ——— WebAuthn / биометрия ———

export function isWebAuthnAvailable(
  nav: unknown = typeof navigator !== 'undefined' ? navigator : undefined,
): boolean {
  const n = nav as
    | { PublicKeyCredential?: unknown; credentials?: { create?: unknown; get?: unknown } }
    | null
    | undefined;
  return !!(
    n &&
    typeof n.PublicKeyCredential === 'function' &&
    n.credentials &&
    typeof n.credentials.create === 'function' &&
    typeof n.credentials.get === 'function'
  );
}

export interface WebAuthnOptions {
  rpName?: string;
  timeout?: number;
  excludeCredentials?: { id: string; type: 'public-key' }[];
}

/** Опции регистрации платформенного аутентификатора (биометрия/PIN ОС). */
export function buildWebAuthnOptions(userName: string, rpId = 'itsnotes.local', opts: WebAuthnOptions = {}) {
  return {
    challenge: b64url(randomBytes(32)),
    rp: { name: opts.rpName ?? 'itsnotes', id: rpId },
    user: {
      id: b64url(randomBytes(16)),
      name: userName || 'user',
      displayName: userName || tr("Пользователь"),
    },
    pubKeyCredParams: [
      { type: 'public-key' as const, alg: -7 },
      { type: 'public-key' as const, alg: -257 },
    ],
    authenticatorSelection: {
      authenticatorAttachment: 'platform' as const,
      userVerification: 'preferred' as const,
      residentKey: 'preferred' as const,
    },
    timeout: opts.timeout ?? 60000,
    attestation: 'none' as const,
    ...(opts.excludeCredentials ? { excludeCredentials: opts.excludeCredentials } : {}),
  };
}

/** Опции запроса входа по WebAuthn. */
export function buildWebAuthnRequestOptions(rpId = 'itsnotes.local', opts: WebAuthnOptions = {}) {
  return {
    challenge: b64url(randomBytes(32)),
    rpId,
    userVerification: 'preferred' as const,
    timeout: opts.timeout ?? 60000,
  };
}

// ——— Тревожный режим (panic) ———

export interface PanicState {
  active: boolean;
  activatedAt?: string;
}

export interface PanicPolicy {
  hidePreviews: boolean;
  clearClipboard: boolean;
  lockApp: boolean;
  blockNetwork: boolean;
}

export function createPanicState(): PanicState {
  return { active: false };
}

export function activatePanic(_state: PanicState, now: Date = new Date()): PanicState {
  return { active: true, activatedAt: now.toISOString() };
}

export function deactivatePanic(_state: PanicState): PanicState {
  return { active: false };
}

export function isPanicActive(state: PanicState | null | undefined): boolean {
  return !!state?.active;
}

export function createPanicPolicy(opts: Partial<PanicPolicy> = {}): PanicPolicy {
  return {
    hidePreviews: true,
    clearClipboard: true,
    lockApp: true,
    blockNetwork: false,
    ...opts,
  };
}

/** Скрывает содержимое строки, сохраняя длину и пробелы. */
export function redactText(text: string): string {
  return (text ?? '').replace(/\S/g, '•');
}

/** Обезличивает страницу для тревожного режима: текст, заголовок, комментарии, свойства. */
export function redactPage(page: Page): Page {
  const blocks = (page.blocks ?? []).map((b) => ({
    ...b,
    text: redactText(b.text ?? ''),
    ...(b.caption !== undefined ? { caption: redactText(b.caption) } : {}),
    ...(b.src !== undefined ? { src: '' } : {}),
    ...(b.sketch !== undefined ? { sketch: undefined } : {}),
    ...(b.sketchFile !== undefined ? { sketchFile: undefined } : {}),
  }));
  const comments = (page.comments ?? []).map((c) => ({
    ...c,
    text: redactText(c.text),
    quote: redactText(c.quote),
    ...(c.replies
      ? { replies: c.replies.map((r) => ({ ...r, text: redactText(r.text) })) }
      : {}),
  }));
  const properties = page.properties
    ? Object.fromEntries(Object.entries(page.properties).map(([k, v]) => [k, redactText(v)]))
    : undefined;
  return {
    ...page,
    title: redactText(page.title ?? ''),
    tags: [],
    blocks,
    ...(comments.length ? { comments } : {}),
    ...(properties ? { properties } : {}),
  };
}
