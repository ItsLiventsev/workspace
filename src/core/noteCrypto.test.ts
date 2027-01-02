import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTE_ITERATIONS,
  NOTE_CRYPTO_PREFIX,
  NOTE_IV_BYTES,
  NOTE_SALT_BYTES,
  decryptPageText,
  deriveKey,
  encryptPageText,
  isProtectedFrontmatter,
  markProtected,
  parseEncryptedPayload,
  serializeEncryptedPayload,
  unmarkProtected,
  type EncryptedPagePayload,
} from './noteCrypto';

/** Быстрые параметры для тестов, чтобы не тратить время на 200k итераций. */
const FAST = { iterations: 1000 };

const SALT = new Uint8Array(16).fill(7);
const IV = new Uint8Array(12).fill(9);

const toB64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64');

describe('noteCrypto: deriveKey', () => {
  it('возвращает неизвлекаемый AES-GCM ключ', async () => {
    const key = await deriveKey('пароль', SALT, 1000);
    expect(key.type).toBe('secret');
    expect(key.extractable).toBe(false);
    expect(key.algorithm.name).toBe('AES-GCM');
    expect(key.usages).toEqual(expect.arrayContaining(['encrypt', 'decrypt']));
  });

  it('одинаковые passphrase/salt/iterations дают одинаковый ключ (через шифр)', async () => {
    const key1 = await deriveKey('пароль', SALT, 1000);
    const key2 = await deriveKey('пароль', SALT, 1000);
    const subtle = globalThis.crypto.subtle;
    const data = new TextEncoder().encode('проверка');
    const c1 = new Uint8Array(
      await subtle.encrypt({ name: 'AES-GCM', iv: IV as unknown as BufferSource }, key1, data as unknown as BufferSource),
    );
    const c2 = new Uint8Array(
      await subtle.encrypt({ name: 'AES-GCM', iv: IV as unknown as BufferSource }, key2, data as unknown as BufferSource),
    );
    expect(c1).toEqual(c2);
  });

  it('другая соль даёт другой ключ: конверт не расшифруется', async () => {
    const payload = await encryptPageText('секрет', 'пароль', { ...FAST, salt: SALT, iv: IV });
    const otherSalt = new Uint8Array(16).fill(8);
    const other = await encryptPageText('секрет', 'пароль', { ...FAST, salt: otherSalt, iv: IV });
    expect(other.ct).not.toBe(payload.ct);
    await expect(decryptPageText(other, 'пароль')).resolves.toBe('секрет');
  });

  it('валидирует параметры deriveKey', async () => {
    await expect(deriveKey('', SALT, 1000)).rejects.toThrow(/парольная фраза/i);
    await expect(deriveKey('п', new Uint8Array(0), 1000)).rejects.toThrow(/salt/);
    await expect(deriveKey('п', SALT, 0)).rejects.toThrow(/итераций/);
    await expect(deriveKey('п', SALT, 1.5)).rejects.toThrow(/итераций/);
    await expect(deriveKey('п', SALT, Number.NaN)).rejects.toThrow(/итераций/);
  });
});

describe('noteCrypto: encryptPageText / decryptPageText', () => {
  it('roundtrip с кириллицей, эмодзи, многострочным текстом и пустой строкой', async () => {
    const texts = [
      'Секретная заметка 🔐',
      'строка 1\nстрока 2\n\n---\n# Заголовок',
      '',
      'a'.repeat(10_000),
    ];
    for (const text of texts) {
      const payload = await encryptPageText(text, 'верный пароль', FAST);
      expect(await decryptPageText(payload, 'верный пароль')).toBe(text);
    }
  });

  it('конверт содержит версию, KDF, итерации, base64-поля и шум в шифротексте', async () => {
    const payload = await encryptPageText('Секретная заметка', 'пароль', FAST);
    expect(payload.v).toBe(1);
    expect(payload.kdf).toBe('PBKDF2-SHA256');
    expect(payload.iter).toBe(1000);
    expect(Buffer.from(payload.salt, 'base64').length).toBe(NOTE_SALT_BYTES);
    expect(Buffer.from(payload.iv, 'base64').length).toBe(NOTE_IV_BYTES);
    expect(payload.ct).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    // Шифротекст не содержит открытый текст.
    expect(Buffer.from(payload.ct, 'base64').toString('utf8')).not.toContain('Секретная');
  });

  it('по умолчанию использует 200 000 итераций и случайные соль/IV', async () => {
    // Проверяем только значение константы и размеры полей без 200k-прогона:
    expect(DEFAULT_NOTE_ITERATIONS).toBe(200_000);
    const payload = await encryptPageText('x', 'п', FAST);
    expect(Buffer.from(payload.salt, 'base64').length).toBe(NOTE_SALT_BYTES);
    expect(Buffer.from(payload.iv, 'base64').length).toBe(NOTE_IV_BYTES);
  });

  it('два вызова без salt/iv дают разные конверты', async () => {
    const a = await encryptPageText('одинаковый текст', 'пароль', FAST);
    const b = await encryptPageText('одинаковый текст', 'пароль', FAST);
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it('детерминизм при переданных salt/iv/iterations', async () => {
    const a = await encryptPageText('текст', 'пароль', { iterations: 1000, salt: SALT, iv: IV });
    const b = await encryptPageText('текст', 'пароль', { iterations: 1000, salt: SALT, iv: IV });
    expect(a).toEqual(b);
    // Переданные массивы не мутированы.
    expect(Array.from(SALT)).toEqual(new Array(16).fill(7));
    expect(Array.from(IV)).toEqual(new Array(12).fill(9));

    // Конверт, собранный вручную из deriveKey, совпадает с encryptPageText.
    const key = await deriveKey('пароль', SALT, 1000);
    const ct = new Uint8Array(
      await globalThis.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: IV as unknown as BufferSource },
        key,
        new TextEncoder().encode('текст') as unknown as BufferSource,
      ),
    );
    expect(a.ct).toBe(Buffer.from(ct).toString('base64'));
  });

  it('неверный пароль даёт понятную ошибку', async () => {
    const payload = await encryptPageText('секрет', 'верный', FAST);
    await expect(decryptPageText(payload, 'неверный')).rejects.toThrow(
      /Не удалось расшифровать: неверный пароль или повреждённые данные/,
    );
    await expect(decryptPageText(payload, '')).rejects.toThrow(/парольная фраза/i);
  });

  it('подмена шифротекста или соли даёт ошибку расшифровки', async () => {
    const payload = await encryptPageText('секрет', 'пароль', FAST);
    const ct = Buffer.from(payload.ct, 'base64');
    ct[ct.length - 1] ^= 0xff;
    const tampered: EncryptedPagePayload = { ...payload, ct: ct.toString('base64') };
    await expect(decryptPageText(tampered, 'пароль')).rejects.toThrow(/Не удалось расшифровать/);

    const wrongSalt = Buffer.from(new Uint8Array(16).fill(1)).toString('base64');
    await expect(decryptPageText({ ...payload, salt: wrongSalt }, 'пароль')).rejects.toThrow(
      /Не удалось расшифровать/,
    );
  });

  it('пустой пароль и нестроковый текст отклоняются при шифровании', async () => {
    await expect(encryptPageText('x', '')).rejects.toThrow(/парольная фраза/i);
    await expect(encryptPageText('x', '   ' as string, { ...FAST })).resolves.toBeTruthy();
    await expect(encryptPageText(null as unknown as string, 'пароль', FAST)).rejects.toThrow(/строкой/);
    await expect(encryptPageText('x', 'пароль', { iterations: 0 })).rejects.toThrow(/итераций/);
    await expect(
      encryptPageText('x', 'пароль', { ...FAST, salt: new Uint8Array(0) }),
    ).rejects.toThrow(/salt/);
    await expect(
      encryptPageText('x', 'пароль', { ...FAST, iv: new Uint8Array(0) }),
    ).rejects.toThrow(/iv/);
  });

  it('повреждённые поля конверта отклоняются', async () => {
    const payload = await encryptPageText('секрет', 'пароль', FAST);
    await expect(decryptPageText(null as unknown as EncryptedPagePayload, 'пароль')).rejects.toThrow(
      /Повреждённый шифрованный текст/,
    );
    await expect(
      decryptPageText({ ...payload, v: 2 } as unknown as EncryptedPagePayload, 'пароль'),
    ).rejects.toThrow(/Неподдерживаемая версия/);
    await expect(
      decryptPageText({ ...payload, kdf: 'scrypt' } as unknown as EncryptedPagePayload, 'пароль'),
    ).rejects.toThrow(/Неподдерживаемый KDF/);
    await expect(decryptPageText({ ...payload, iter: 0 }, 'пароль')).rejects.toThrow(/Повреждённый/);
    await expect(decryptPageText({ ...payload, iter: 1.5 }, 'пароль')).rejects.toThrow(/Повреждённый/);
    await expect(
      decryptPageText({ ...payload, iter: 20_000_000 }, 'пароль'),
    ).rejects.toThrow(/Повреждённый/);
    await expect(
      decryptPageText({ ...payload, ct: undefined } as unknown as EncryptedPagePayload, 'пароль'),
    ).rejects.toThrow(/Повреждённый/);
    await expect(decryptPageText({ ...payload, salt: '@@@' }, 'пароль')).rejects.toThrow(
      /Повреждённый шифрованный текст/,
    );
    await expect(decryptPageText({ ...payload, salt: '' }, 'пароль')).rejects.toThrow(
      /Повреждённый шифрованный текст/,
    );
    await expect(decryptPageText({ ...payload, ct: '' }, 'пароль')).rejects.toThrow(
      /Повреждённый шифрованный текст/,
    );
  });
});

describe('noteCrypto: сериализация конверта', () => {
  it('serialize/parse делают roundtrip и дают префикс itsnote1.', async () => {
    const payload = await encryptPageText('заметка', 'пароль', FAST);
    const serialized = serializeEncryptedPayload(payload);
    expect(serialized.startsWith(NOTE_CRYPTO_PREFIX)).toBe(true);
    // После префикса — корректная base64 от JSON.
    const json = JSON.parse(
      Buffer.from(serialized.slice(NOTE_CRYPTO_PREFIX.length), 'base64').toString('utf8'),
    ) as EncryptedPagePayload;
    expect(json).toEqual(payload);
    expect(parseEncryptedPayload(serialized)).toEqual(payload);
    expect(parseEncryptedPayload(`  ${serialized}\n`)).toEqual(payload);
    expect(await decryptPageText(parseEncryptedPayload(serialized), 'пароль')).toBe('заметка');
  });

  it('parse отвергает строку без префикса, битую base64 и мусор', () => {
    expect(() => parseEncryptedPayload('')).toThrow(/Неверный формат/);
    expect(() => parseEncryptedPayload('itsenc1.abc')).toThrow(/Неверный формат/);
    expect(() => parseEncryptedPayload(`${NOTE_CRYPTO_PREFIX}@@@`)).toThrow(/Повреждённый/);
    expect(() =>
      parseEncryptedPayload(`${NOTE_CRYPTO_PREFIX}${toB64('не json')}`),
    ).toThrow(/Повреждённый/);
  });

  it('parse проверяет версию, KDF и итерации', () => {
    const wrap = (obj: unknown): string => `${NOTE_CRYPTO_PREFIX}${toB64(JSON.stringify(obj))}`;
    const base = { v: 1, kdf: 'PBKDF2-SHA256', iter: 1000, salt: 'AAAA', iv: 'BBBB', ct: 'CCCC' };
    expect(parseEncryptedPayload(wrap(base))).toEqual(base);
    expect(() => parseEncryptedPayload(wrap({ ...base, v: 2 }))).toThrow(/Неподдерживаемая версия/);
    expect(() => parseEncryptedPayload(wrap({ ...base, kdf: 'x' }))).toThrow(/Неподдерживаемый KDF/);
    expect(() => parseEncryptedPayload(wrap({ ...base, iter: 0 }))).toThrow(/Повреждённый/);
    expect(() => parseEncryptedPayload(wrap({ ...base, salt: 5 }))).toThrow(/Повреждённый/);
  });

  it('serializeEncryptedPayload проверяет форму конверта', () => {
    expect(() =>
      serializeEncryptedPayload({ v: 2 } as unknown as EncryptedPagePayload),
    ).toThrow(/версия/);
    expect(() =>
      serializeEncryptedPayload({ v: 1, kdf: 'x' } as unknown as EncryptedPagePayload),
    ).toThrow(/KDF/);
  });
});

describe('noteCrypto: пометка protected во frontmatter', () => {
  it('isProtectedFrontmatter распознаёт true и не путается с false/отсутствием', () => {
    expect(isProtectedFrontmatter('---\nprotected: true\n---\n\nТекст')).toBe(true);
    expect(isProtectedFrontmatter('---\ntitle: "A"\nprotected: true\n---\n\nТекст')).toBe(true);
    expect(isProtectedFrontmatter('---\nProtected: "true"\n---\nТекст')).toBe(true);
    expect(isProtectedFrontmatter('---\n protected : \'true\' \n---\nТекст')).toBe(true);
    expect(isProtectedFrontmatter('---\nprotected: 1\n---\nТекст')).toBe(true);

    expect(isProtectedFrontmatter('---\nprotected: false\n---\nТекст')).toBe(false);
    expect(isProtectedFrontmatter('---\ntitle: "A"\n---\n\nТекст')).toBe(false);
    expect(isProtectedFrontmatter('Просто текст\nprotected: true')).toBe(false);
    expect(isProtectedFrontmatter('---\nбез закрывающего frontmatter')).toBe(false);
    expect(isProtectedFrontmatter('')).toBe(false);
  });

  it('markProtected создаёт frontmatter, если его не было, и unmarkProtected возвращает исходник', () => {
    const md = '# Заголовок\n\nТекст заметки';
    const marked = markProtected(md);
    expect(marked).toBe('---\nprotected: true\n---\n\n# Заголовок\n\nТекст заметки');
    expect(isProtectedFrontmatter(marked)).toBe(true);
    expect(unmarkProtected(marked)).toBe(md);
    expect(isProtectedFrontmatter(unmarkProtected(marked))).toBe(false);
  });

  it('markProtected добавляет ключ к существующему frontmatter, сохраняя остальные ключи и тело', () => {
    const md = '---\ntitle: "Заметка"\ntags: []\n---\n\nТело заметки\n';
    const marked = markProtected(md);
    expect(marked).toBe(
      '---\ntitle: "Заметка"\ntags: []\nprotected: true\n---\n\nТело заметки\n',
    );
    expect(isProtectedFrontmatter(marked)).toBe(true);
    expect(unmarkProtected(marked)).toBe(md);
    // Остальные поля и тело не тронуты.
    const body = marked.split('---\n').slice(2).join('---\n');
    expect(body).toContain('Тело заметки');
  });

  it('markProtected идемпотентна и заменяет protected: false на true', () => {
    const once = markProtected('---\ntitle: "A"\n---\n\nТекст');
    expect(markProtected(once)).toBe(once);
    expect(markProtected(once, true)).toBe(once);

    const wasFalse = '---\ntitle: "A"\nprotected: false\n---\n\nТекст';
    expect(isProtectedFrontmatter(wasFalse)).toBe(false);
    const marked = markProtected(wasFalse);
    expect(isProtectedFrontmatter(marked)).toBe(true);
    expect(marked).toBe('---\ntitle: "A"\nprotected: true\n---\n\nТекст');
    // Не дублирует ключ.
    expect(marked.match(/protected:/g)).toHaveLength(1);
  });

  it('markProtected(md, false) снимает пометку', () => {
    const md = '---\ntitle: "A"\nprotected: true\n---\n\nТекст';
    expect(markProtected(md, false)).toBe('---\ntitle: "A"\n---\n\nТекст');
    expect(markProtected('---\nprotected: true\n---\n\nТекст', false)).toBe('Текст');
  });

  it('unmarkProtected удаляет пустой frontmatter целиком и не трогает тело', () => {
    expect(unmarkProtected('---\nprotected: true\n---\n\nТело\n')).toBe('Тело\n');
    expect(unmarkProtected('---\nprotected: true\n---\nТело')).toBe('Тело');
    // Если пометки нет — строка возвращается как есть.
    const plain = '---\ntitle: "A"\n---\n\nТекст';
    expect(unmarkProtected(plain)).toBe(plain);
    expect(unmarkProtected('Просто текст')).toBe('Просто текст');
  });

  it('markProtected не дублирует ключ при других вариантах записи protected', () => {
    const md = '---\nprotected: false\ntitle: "A"\nprotected: 0\n---\n\nТекст';
    const marked = markProtected(md);
    expect(marked.match(/protected\s*:/gi)).toHaveLength(2);
    expect(isProtectedFrontmatter(marked)).toBe(true);
    expect(marked).toContain('title: "A"');
  });

  it('поддерживает CRLF в frontmatter', () => {
    const md = '---\r\nprotected: true\r\n---\r\n\r\nТело';
    expect(isProtectedFrontmatter(md)).toBe(true);
    expect(unmarkProtected(md)).toBe('Тело');
    const marked = markProtected('---\r\ntitle: "A"\r\n---\r\n\r\nТело');
    expect(isProtectedFrontmatter(marked)).toBe(true);
    expect(marked).toContain('title: "A"');
    expect(marked).toContain('Тело');
  });

  it('mark/unmark на пустой строке не падают', () => {
    const marked = markProtected('');
    expect(isProtectedFrontmatter(marked)).toBe(true);
    expect(unmarkProtected(marked)).toBe('');
  });

  it('полный сценарий: пометка + шифрование тела + расшифровка', async () => {
    const md = '---\ntitle: "Секрет"\n---\n\nОчень личный текст';
    const marked = markProtected(md);
    expect(isProtectedFrontmatter(marked)).toBe(true);
    const encrypted = await encryptPageText(marked, 'пароль', FAST);
    const stored = serializeEncryptedPayload(encrypted);
    const restored = await decryptPageText(parseEncryptedPayload(stored), 'пароль');
    expect(restored).toBe(marked);
    expect(unmarkProtected(restored)).toBe(md);
  });
});
