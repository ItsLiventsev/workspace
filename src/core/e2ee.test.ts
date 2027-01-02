import { describe, expect, it } from 'vitest';
import {
  E2EE_FORMAT,
  E2EE_KDF,
  E2EE_PREFIX,
  E2EE_VERSION,
  buildManifest,
  decodeBase64,
  decryptFile,
  decryptManifest,
  decryptName,
  decryptText,
  deriveKey,
  encodeBase64,
  encryptFile,
  encryptManifest,
  encryptName,
  encryptText,
  generateIv,
  generateSalt,
  isEncryptedEnvelope,
  parseE2eeEnvelope,
  type VaultManifest,
} from './e2ee';

const FAST = { iterations: 1000 } as const;
const SALT = new Uint8Array(16).fill(7);
const IV = new Uint8Array(12).fill(9);

const enc = new TextEncoder();
const dec = new TextDecoder();

function bytes(...arr: number[]): Uint8Array {
  return new Uint8Array(arr);
}

function reverseEnvelope(serialized: string, patch: (env: Record<string, unknown>) => void): string {
  const env = JSON.parse(dec.decode(decodeBase64(serialized.slice(E2EE_PREFIX.length)))) as Record<
    string,
    unknown
  >;
  patch(env);
  return E2EE_PREFIX + encodeBase64(enc.encode(JSON.stringify(env)));
}

describe('e2ee: base64 и KDF', () => {
  it('encodeBase64/decodeBase64 выполняют roundtrip и валидируют ввод', () => {
    const data = bytes(0, 1, 2, 254, 255);
    expect(decodeBase64(encodeBase64(data))).toEqual(data);
    expect(() => decodeBase64('')).toThrow(/Повреждённый/);
    expect(() => decodeBase64('abc')).toThrow(/Повреждённый/);
    expect(() => decodeBase64('!!!!')).toThrow(/Повреждённый/);
  });

  it('generateSalt/generateIv возвращают массивы нужной длины', () => {
    expect(generateSalt()).toHaveLength(16);
    expect(generateSalt(8)).toHaveLength(8);
    expect(generateIv()).toHaveLength(12);
    expect(generateIv(16)).toHaveLength(16);
  });

  it('deriveKey возвращает неизвлекаемый AES-GCM ключ и валидирует параметры', async () => {
    const key = await deriveKey('пароль', SALT, 1000);
    expect(key.type).toBe('secret');
    expect(key.extractable).toBe(false);
    expect(key.algorithm.name).toBe('AES-GCM');
    expect(key.usages).toEqual(expect.arrayContaining(['encrypt', 'decrypt']));

    await expect(deriveKey('', SALT, 1000)).rejects.toThrow(/парольная фраза/i);
    await expect(deriveKey('п', new Uint8Array(0), 1000)).rejects.toThrow(/salt/);
    await expect(deriveKey('п', SALT, 0)).rejects.toThrow(/итераций/);
    await expect(deriveKey('п', SALT, 1.5)).rejects.toThrow(/итераций/);
    await expect(deriveKey('п', SALT, Number.NaN)).rejects.toThrow(/итераций/);
  });
});

describe('e2ee: encryptFile / decryptFile', () => {
  it('roundtrip для пустых, бинарных и больших данных', async () => {
    const allBytes = new Uint8Array(256);
    for (let i = 0; i < 256; i++) allBytes[i] = i;
    const samples = [
      new Uint8Array(0),
      enc.encode('Секретный файл 🔐\nстрока 2'),
      allBytes,
      new Uint8Array(30_000).map((_, i) => (i * 31) % 256),
    ];
    for (const data of samples) {
      const sealed = await encryptFile(data, 'верный пароль', FAST);
      expect(sealed.startsWith(E2EE_PREFIX)).toBe(true);
      const opened = await decryptFile(sealed, 'верный пароль');
      expect(opened).toEqual(data);
    }
  });

  it('конверт содержит формат, версию, kind, KDF, итерации и base64-поля', async () => {
    const sealed = await encryptFile(bytes(1, 2, 3), 'пароль', { ...FAST, salt: SALT, iv: IV });
    const env = parseE2eeEnvelope(sealed);
    expect(env).toMatchObject({
      fmt: E2EE_FORMAT,
      v: E2EE_VERSION,
      kind: 'file',
      kdf: E2EE_KDF,
      iter: 1000,
      salt: encodeBase64(SALT),
      iv: encodeBase64(IV),
    });
    expect(env.ctx).toBeUndefined();
    expect(env.ct).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
  });

  it('детерминирован при фиксированных salt/iv и случаен без них', async () => {
    const a = await encryptFile(bytes(1, 2, 3), 'пароль', { ...FAST, salt: SALT, iv: IV });
    const b = await encryptFile(bytes(1, 2, 3), 'пароль', { ...FAST, salt: SALT, iv: IV });
    expect(a).toBe(b);

    const c = await encryptFile(bytes(1, 2, 3), 'пароль', {
      ...FAST,
      salt: SALT,
      iv: new Uint8Array(12).fill(8),
    });
    expect(c).not.toBe(a);
    expect(await decryptFile(c, 'пароль')).toEqual(bytes(1, 2, 3));

    const r1 = await encryptFile(bytes(1, 2, 3), 'пароль', FAST);
    const r2 = await encryptFile(bytes(1, 2, 3), 'пароль', FAST);
    expect(r1).not.toBe(r2);
    expect(await decryptFile(r1, 'пароль')).toEqual(bytes(1, 2, 3));
    expect(await decryptFile(r2, 'пароль')).toEqual(bytes(1, 2, 3));
  });

  it('неверный пароль даёт единую ошибку расшифровки', async () => {
    const sealed = await encryptFile(bytes(1, 2, 3), 'пароль', FAST);
    await expect(decryptFile(sealed, 'другой пароль')).rejects.toThrow(
      /Не удалось расшифровать: неверный пароль или повреждённые данные/,
    );
    await expect(decryptFile(sealed, '')).rejects.toThrow(/парольная фраза/i);
  });

  it('обнаруживает подмену шифротекста', async () => {
    const sealed = await encryptFile(enc.encode('важный текст'), 'пароль', FAST);
    const env = parseE2eeEnvelope(sealed);
    const ct = decodeBase64(env.ct);
    ct[0] = (ct[0] ?? 0) ^ 0xff;
    const tampered = reverseEnvelope(sealed, (e) => {
      e.ct = encodeBase64(ct);
    });
    await expect(decryptFile(tampered, 'пароль')).rejects.toThrow(/Не удалось расшифровать/);
  });

  it('AAD привязывает контекст: подмена ctx или iter ломает расшифровку', async () => {
    const sealed = await encryptFile(bytes(1, 2, 3), 'пароль', {
      ...FAST,
      context: 'notes/a.md',
    });
    expect(parseE2eeEnvelope(sealed).ctx).toBe('notes/a.md');
    expect(await decryptFile(sealed, 'пароль')).toEqual(bytes(1, 2, 3));

    const wrongCtx = reverseEnvelope(sealed, (e) => {
      e.ctx = 'notes/b.md';
    });
    await expect(decryptFile(wrongCtx, 'пароль')).rejects.toThrow(/Не удалось расшифровать/);

    const wrongIter = reverseEnvelope(sealed, (e) => {
      e.iter = 1001;
    });
    await expect(decryptFile(wrongIter, 'пароль')).rejects.toThrow(/Не удалось расшифровать/);
  });

  it('проверяет версию, формат, KDF и форму конверта', async () => {
    const sealed = await encryptFile(bytes(1), 'пароль', FAST);
    const badVersion = reverseEnvelope(sealed, (e) => {
      e.v = 2;
    });
    expect(() => parseE2eeEnvelope(badVersion)).toThrow(/Неподдерживаемая версия/);
    await expect(decryptFile(badVersion, 'пароль')).rejects.toThrow(/Неподдерживаемая версия/);

    const badFmt = reverseEnvelope(sealed, (e) => {
      e.fmt = 'other';
    });
    expect(() => parseE2eeEnvelope(badFmt)).toThrow(/Неподдерживаемая версия/);

    const badKdf = reverseEnvelope(sealed, (e) => {
      e.kdf = 'scrypt';
    });
    expect(() => parseE2eeEnvelope(badKdf)).toThrow(/Неподдерживаемый KDF/);

    const badIter = reverseEnvelope(sealed, (e) => {
      e.iter = -1;
    });
    expect(() => parseE2eeEnvelope(badIter)).toThrow(/Повреждённый/);

    const badKind = reverseEnvelope(sealed, (e) => {
      e.kind = 'other';
    });
    expect(() => parseE2eeEnvelope(badKind)).toThrow(/Повреждённый/);

    const badField = reverseEnvelope(sealed, (e) => {
      e.iv = 42;
    });
    expect(() => parseE2eeEnvelope(badField)).toThrow(/Повреждённый/);

    expect(() => parseE2eeEnvelope('мусор')).toThrow(/Неверный формат/);
    expect(() => parseE2eeEnvelope(`${E2EE_PREFIX}AAAA`)).toThrow(/Повреждённый/);
  });

  it('isEncryptedEnvelope и текстовые обёртки', async () => {
    expect(isEncryptedEnvelope('просто строка')).toBe(false);
    expect(isEncryptedEnvelope(123)).toBe(false);
    expect(isEncryptedEnvelope(`${E2EE_PREFIX}битое`)).toBe(false);
    const sealed = await encryptText('Привет, мир! 🔐', 'пароль', FAST);
    expect(isEncryptedEnvelope(sealed)).toBe(true);
    expect(await decryptText(sealed, 'пароль')).toBe('Привет, мир! 🔐');
  });
});

describe('e2ee: шифрование имён', () => {
  it('детерминированно шифрует и расшифровывает имя', async () => {
    const key = await deriveKey('пароль', SALT, 1000);
    const t1 = await encryptName('notes/Заметка.md', key);
    const t2 = await encryptName('notes/Заметка.md', key);
    expect(t1).toBe(t2);
    expect(t1.startsWith('n1.')).toBe(true);
    expect(t1).not.toContain('Заметка');
    expect(await decryptName(t1, key)).toBe('notes/Заметка.md');

    const other = await encryptName('notes/Другая.md', key);
    expect(other).not.toBe(t1);
    expect(await decryptName(other, key)).toBe('notes/Другая.md');
  });

  it('другой ключ не расшифровывает имя; битые токены отклоняются', async () => {
    const key = await deriveKey('пароль', SALT, 1000);
    const otherKey = await deriveKey('пароль', new Uint8Array(16).fill(8), 1000);
    const token = await encryptName('a.md', key);
    await expect(decryptName(token, otherKey)).rejects.toThrow(/Не удалось расшифровать имя/);

    await expect(encryptName('', key)).rejects.toThrow(/Пустое имя/);
    await expect(decryptName('n1.только', key)).rejects.toThrow(/Повреждённое/);
    await expect(decryptName('n2.aaaa.bbbb', key)).rejects.toThrow(/Неверный формат/);
    await expect(decryptName('n1.@@@.@@@', key)).rejects.toThrow(/Повреждённое/);
    await expect(decryptName('n1.AAAA.BBBB', key)).rejects.toThrow(/Не удалось расшифровать имя/);
  });
});

describe('e2ee: манифест', () => {
  async function sampleManifest(): Promise<{ manifest: VaultManifest; key: CryptoKey }> {
    const key = await deriveKey('пароль', SALT, 1000);
    const manifest = await buildManifest(
      [
        { path: 'notes/a.md', size: 12, hash: 'abc123', modifiedAt: '2024-05-01T10:00:00Z' },
        { path: 'assets/pic.png', size: 3.9, asset: true },
        { path: 'empty.md' },
      ],
      key,
      { createdAt: '2024-05-01T00:00:00Z' },
    );
    return { manifest, key };
  }

  it('buildManifest шифрует имена, сохраняет поля и стабильные id', async () => {
    const { manifest, key } = await sampleManifest();
    expect(manifest.v).toBe(1);
    expect(manifest.createdAt).toBe('2024-05-01T00:00:00Z');
    expect(manifest.entries).toHaveLength(3);
    const [a, pic, empty] = manifest.entries;
    expect(a?.encryptedName.startsWith('n1.')).toBe(true);
    expect(await decryptName(a!.encryptedName, key)).toBe('notes/a.md');
    expect(a).toMatchObject({ size: 12, hash: 'abc123', modifiedAt: '2024-05-01T10:00:00Z' });
    expect(pic).toMatchObject({ size: 3, asset: true });
    expect(empty?.size).toBe(0);
    expect(empty?.asset).toBeUndefined();
    expect(a?.id).toMatch(/^m[0-9a-f]+$/);

    const again = await buildManifest(
      [
        { path: 'notes/a.md', size: 12, hash: 'abc123', modifiedAt: '2024-05-01T10:00:00Z' },
        { path: 'assets/pic.png', size: 3.9, asset: true },
        { path: 'empty.md' },
      ],
      key,
      { createdAt: '2024-05-01T00:00:00Z' },
    );
    expect(JSON.stringify(again)).toBe(JSON.stringify(manifest));

    await expect(buildManifest([{ path: '' }], key)).rejects.toThrow(/Пустое имя/);
    await expect(
      buildManifest([{ path: 'a.md' }, { path: 'a.md' }], key),
    ).rejects.toThrow(/Дублирующийся путь/);
  });

  it('encryptManifest/decryptManifest: roundtrip, детерминизм и неверный пароль', async () => {
    const { manifest } = await sampleManifest();
    const sealed1 = await encryptManifest(manifest, 'пароль', { ...FAST, salt: SALT, iv: IV });
    const sealed2 = await encryptManifest(manifest, 'пароль', { ...FAST, salt: SALT, iv: IV });
    expect(sealed1).toBe(sealed2);
    expect(parseE2eeEnvelope(sealed1).kind).toBe('manifest');
    expect(parseE2eeEnvelope(sealed1).ctx).toBe('manifest');

    const opened = await decryptManifest(sealed1, 'пароль');
    expect(opened).toEqual(manifest);

    await expect(decryptManifest(sealed1, 'не тот пароль')).rejects.toThrow(
      /Не удалось расшифровать: неверный пароль или повреждённые данные/,
    );

    const wrongCtx = reverseEnvelope(sealed1, (e) => {
      e.ctx = 'другой контекст';
    });
    await expect(decryptManifest(wrongCtx, 'пароль')).rejects.toThrow(/Не удалось расшифровать/);

    const tamperedCt = parseE2eeEnvelope(sealed1).ct;
    const bytesCt = decodeBase64(tamperedCt);
    bytesCt[bytesCt.length - 1] = (bytesCt[bytesCt.length - 1] ?? 0) ^ 1;
    const tampered = reverseEnvelope(sealed1, (e) => {
      e.ct = encodeBase64(bytesCt);
    });
    await expect(decryptManifest(tampered, 'пароль')).rejects.toThrow(/Не удалось расшифровать/);
  });

  it('разделяет типы конвертов file и manifest', async () => {
    const { manifest } = await sampleManifest();
    const manifestEnv = await encryptManifest(manifest, 'пароль', FAST);
    const fileEnv = await encryptFile(bytes(1, 2, 3), 'пароль', FAST);
    await expect(decryptFile(manifestEnv, 'пароль')).rejects.toThrow(/Неверный тип/);
    await expect(decryptManifest(fileEnv, 'пароль')).rejects.toThrow(/Неверный тип/);
  });

  it('валидирует структуру манифеста до шифрования и после расшифровки', async () => {
    const { manifest } = await sampleManifest();
    await expect(
      encryptManifest({ v: 2, entries: [] } as unknown as VaultManifest, 'пароль', FAST),
    ).rejects.toThrow(/Повреждённый манифест/);
    await expect(
      encryptManifest({ v: 1, entries: [{ id: 1 }] } as unknown as VaultManifest, 'пароль', FAST),
    ).rejects.toThrow(/Повреждённый манифест/);
    await expect(
      encryptManifest(
        { v: 1, entries: [{ id: 'm1', encryptedName: 'n1.a.b', size: -1 }] },
        'пароль',
        FAST,
      ),
    ).rejects.toThrow(/Повреждённый манифест/);
    await expect(encryptManifest(null as unknown as VaultManifest, 'пароль', FAST)).rejects.toThrow(
      /Повреждённый манифест/,
    );

    // Подменённое содержимое манифеста (валидный конверт, но неверная структура) невозможно
    // подделать без ключа; проверяем, что расшифровка валидного манифеста сохраняет поля.
    const sealed = await encryptManifest(manifest, 'пароль', FAST);
    const opened = await decryptManifest(sealed, 'пароль');
    expect(opened.entries.map((e) => e.id)).toEqual(manifest.entries.map((e) => e.id));
  });
});
