import { tr } from './i18n';
/**
 * P2-21: шифрование отдельных заметок.
 *
 * Заметка шифруется парольной фразой через PBKDF2-HMAC-SHA256 + AES-256-GCM
 * (WebCrypto, `globalThis.crypto.subtle`). На выходе — конверт с версией,
 * параметрами KDF, солью, IV и шифротекстом; конверт сериализуется в
 * `itsnote1.<base64>` и разбирается обратно. Дополнительно — помощники
 * для пометки `protected: true` во frontmatter markdown-заметки.
 *
 * Неверный пароль или повреждённые данные дают единую ошибку расшифровки.
 */

/** Префикс сериализованного шифрованного конверта. */
export const NOTE_CRYPTO_PREFIX = 'itsnote1.';

/** Версия формата конверта. */
export const NOTE_CRYPTO_VERSION = 1;

/** Идентификатор KDF в конверте. */
export const NOTE_KDF = 'PBKDF2-SHA256';

/** Число итераций PBKDF2 по умолчанию. */
export const DEFAULT_NOTE_ITERATIONS = 200_000;

/** Максимально допустимое число итераций (защита от подмены в конверте). */
export const MAX_NOTE_ITERATIONS = 10_000_000;

/** Размер соли по умолчанию в байтах. */
export const NOTE_SALT_BYTES = 16;

/** Размер IV для AES-GCM в байтах. */
export const NOTE_IV_BYTES = 12;

/** Ключ frontmatter, помечающий заметку как защищённую. */
export const PROTECTED_KEY = 'protected';

/** Параметры шифрования заметки. salt/iv можно передать для детерминизма. */
export interface PageCryptoOptions {
  /** Число итераций PBKDF2 (по умолчанию DEFAULT_NOTE_ITERATIONS). */
  iterations?: number;
  /** Соль KDF (по умолчанию случайные 16 байт). */
  salt?: Uint8Array;
  /** Вектор инициализации AES-GCM (по умолчанию случайные 12 байт). */
  iv?: Uint8Array;
}

/** Шифрованный конверт заметки (бинарные поля — в base64). */
export interface EncryptedPagePayload {
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iter: number;
  salt: string;
  iv: string;
  ct: string;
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

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (!clean || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    throw new Error(tr("Повреждённый шифрованный текст"));
  }
  let bin: string;
  try {
    bin = atob(clean);
  } catch {
    throw new Error(tr("Повреждённый шифрованный текст"));
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function assertPassphrase(passphrase: string): string {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error(tr("Нужна парольная фраза"));
  }
  return passphrase;
}

function normalizeIterations(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > MAX_NOTE_ITERATIONS) {
    throw new Error(tr("Некорректное число итераций KDF"));
  }
  return n;
}

function assertBytes(value: unknown, name: string): Uint8Array {
  if (!(value instanceof Uint8Array) || value.length === 0) {
    throw new Error(tr("Некорректные параметры шифрования: {0}", name));
  }
  return value;
}

/**
 * Выводит AES-256-GCM ключ из парольной фразы и соли через PBKDF2-HMAC-SHA256.
 * Ключ неизвлекаемый, пригоден только для encrypt/decrypt.
 */
export async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = DEFAULT_NOTE_ITERATIONS,
): Promise<CryptoKey> {
  const pass = assertPassphrase(passphrase);
  const s = assertBytes(salt, 'salt');
  const iter = normalizeIterations(iterations);
  const baseKey = await subtle().importKey(
    'raw',
    encoder().encode(pass) as unknown as BufferSource,
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle().deriveKey(
    {
      name: 'PBKDF2',
      salt: s as unknown as BufferSource,
      iterations: iter,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Шифрует текст заметки парольной фразой.
 * При переданных salt/iv/iterations результат детерминирован; без них
 * соль и IV генерируются случайно.
 */
export async function encryptPageText(
  plaintext: string,
  passphrase: string,
  opts: PageCryptoOptions = {},
): Promise<EncryptedPagePayload> {
  const pass = assertPassphrase(passphrase);
  if (typeof plaintext !== 'string') throw new Error(tr("Текст заметки должен быть строкой"));
  const iterations =
    opts.iterations === undefined ? DEFAULT_NOTE_ITERATIONS : normalizeIterations(opts.iterations);
  const salt = opts.salt === undefined ? randomBytes(NOTE_SALT_BYTES) : new Uint8Array(assertBytes(opts.salt, 'salt'));
  const iv = opts.iv === undefined ? randomBytes(NOTE_IV_BYTES) : new Uint8Array(assertBytes(opts.iv, 'iv'));
  const key = await deriveKey(pass, salt, iterations);
  let ct: ArrayBuffer;
  try {
    ct = await subtle().encrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      encoder().encode(plaintext) as unknown as BufferSource,
    );
  } catch {
    throw new Error(tr("Не удалось зашифровать заметку"));
  }
  return {
    v: NOTE_CRYPTO_VERSION,
    kdf: NOTE_KDF,
    iter: iterations,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ct: bytesToB64(new Uint8Array(ct)),
  };
}

function assertPayloadShape(value: unknown): EncryptedPagePayload {
  if (!value || typeof value !== 'object') throw new Error(tr("Повреждённый шифрованный текст"));
  const p = value as Partial<EncryptedPagePayload>;
  if (p.v !== NOTE_CRYPTO_VERSION) throw new Error(tr("Неподдерживаемая версия шифрованной заметки"));
  if (p.kdf !== NOTE_KDF) throw new Error(tr("Неподдерживаемый KDF шифрованной заметки"));
  if (
    typeof p.iter !== 'number' ||
    !Number.isInteger(p.iter) ||
    p.iter < 1 ||
    p.iter > MAX_NOTE_ITERATIONS
  ) {
    throw new Error(tr("Повреждённый шифрованный текст"));
  }
  if (typeof p.salt !== 'string' || typeof p.iv !== 'string' || typeof p.ct !== 'string') {
    throw new Error(tr("Повреждённый шифрованный текст"));
  }
  return {
    v: NOTE_CRYPTO_VERSION,
    kdf: NOTE_KDF,
    iter: p.iter,
    salt: p.salt,
    iv: p.iv,
    ct: p.ct,
  };
}

/**
 * Расшифровывает конверт заметки. Неверный пароль, подмена шифротекста или
 * повреждённые поля дают ошибку «Не удалось расшифровать…» / «Повреждённый…».
 */
export async function decryptPageText(
  payload: EncryptedPagePayload,
  passphrase: string,
): Promise<string> {
  const pass = assertPassphrase(passphrase);
  const p = assertPayloadShape(payload);
  let salt: Uint8Array;
  let iv: Uint8Array;
  let ct: Uint8Array;
  try {
    salt = b64ToBytes(p.salt);
    iv = b64ToBytes(p.iv);
    ct = b64ToBytes(p.ct);
  } catch {
    throw new Error(tr("Повреждённый шифрованный текст"));
  }
  if (salt.length === 0 || iv.length === 0) throw new Error(tr("Повреждённый шифрованный текст"));
  let key: CryptoKey;
  try {
    key = await deriveKey(pass, salt, p.iter);
  } catch {
    throw new Error(tr("Повреждённый шифрованный текст"));
  }
  try {
    const pt = await subtle().decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ct as unknown as BufferSource,
    );
    return decoder().decode(new Uint8Array(pt));
  } catch {
    throw new Error(tr("Не удалось расшифровать: неверный пароль или повреждённые данные"));
  }
}

/** Сериализует конверт в строку `itsnote1.<base64(JSON)>`. */
export function serializeEncryptedPayload(payload: EncryptedPagePayload): string {
  const p = assertPayloadShape(payload);
  const json = JSON.stringify(p);
  return NOTE_CRYPTO_PREFIX + bytesToB64(encoder().encode(json));
}

/** Разбирает строку `itsnote1.<base64(JSON)>` в конверт. */
export function parseEncryptedPayload(text: string): EncryptedPagePayload {
  const raw = (text ?? '').trim();
  if (!raw.startsWith(NOTE_CRYPTO_PREFIX)) {
    throw new Error(tr("Неверный формат шифрованной заметки"));
  }
  let parsed: unknown;
  try {
    const json = decoder().decode(b64ToBytes(raw.slice(NOTE_CRYPTO_PREFIX.length)));
    parsed = JSON.parse(json);
  } catch {
    throw new Error(tr("Повреждённый шифрованный текст"));
  }
  return assertPayloadShape(parsed);
}

// ——— Frontmatter: пометка защищённой заметки ———

const PROTECTED_LINE_RE = new RegExp(`^\\s*${PROTECTED_KEY}\\s*:`, 'i');
const PROTECTED_TRUE_RE = new RegExp(
  `^\\s*${PROTECTED_KEY}\\s*:\\s*(?:true|"true"|'true'|1)\\s*$`,
  'i',
);

interface FrontmatterParts {
  has: boolean;
  lines: string[];
  body: string;
}

function splitFrontmatter(md: string): FrontmatterParts {
  const text = md ?? '';
  const open = /^---[ \t]*\r?\n/.exec(text);
  if (!open) return { has: false, lines: [], body: text };
  const afterOpen = text.slice(open[0].length);
  const closeMatch = /(?:^|\r?\n)---[ \t]*(?:\r?\n|$)/.exec(afterOpen);
  if (!closeMatch) return { has: false, lines: [], body: text };
  const headText = afterOpen.slice(0, closeMatch.index);
  const body = afterOpen.slice(closeMatch.index + closeMatch[0].length);
  const lines = headText === '' ? [] : headText.split(/\r?\n/);
  return { has: true, lines, body };
}

function joinFrontmatter(lines: string[], body: string): string {
  if (!lines.length) return body.replace(/^\r?\n/, '');
  return `---\n${lines.join('\n')}\n---\n${body}`;
}

/** Есть ли во frontmatter markdown-заметки пометка `protected: true`. */
export function isProtectedFrontmatter(md: string): boolean {
  const { has, lines } = splitFrontmatter(md);
  if (!has) return false;
  return lines.some((l) => PROTECTED_TRUE_RE.test(l));
}

/**
 * Ставит (или снимает при value=false) пометку `protected` во frontmatter.
 * Если frontmatter отсутствует, он создаётся. Операция идемпотентна,
 * тело заметки и остальные ключи сохраняются.
 */
export function markProtected(md: string, value = true): string {
  if (!value) return unmarkProtected(md);
  const { has, lines, body } = splitFrontmatter(md);
  if (!has) {
    return `---\n${PROTECTED_KEY}: true\n---\n\n${md ?? ''}`;
  }
  if (lines.some((l) => PROTECTED_LINE_RE.test(l))) {
    const nextLines = lines.map((l) =>
      PROTECTED_LINE_RE.test(l) ? `${PROTECTED_KEY}: true` : l,
    );
    const same = nextLines.length === lines.length && nextLines.every((l, i) => l === lines[i]);
    return same ? (md ?? '') : joinFrontmatter(nextLines, body);
  }
  return joinFrontmatter([...lines, `${PROTECTED_KEY}: true`], body);
}

/**
 * Снимает пометку `protected` из frontmatter. Если других ключей не осталось,
 * пустой frontmatter удаляется. Тело заметки сохраняется.
 */
export function unmarkProtected(md: string): string {
  const { has, lines, body } = splitFrontmatter(md);
  if (!has) return md ?? '';
  if (!lines.some((l) => PROTECTED_LINE_RE.test(l))) return md ?? '';
  const nextLines = lines.filter((l) => !PROTECTED_LINE_RE.test(l));
  return joinFrontmatter(nextLines, body);
}
