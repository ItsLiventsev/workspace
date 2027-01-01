import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  activatePanic,
  buildWebAuthnOptions,
  buildWebAuthnRequestOptions,
  createPanicPolicy,
  createPanicState,
  decryptBackup,
  decryptText,
  deactivatePanic,
  encryptBackup,
  encryptText,
  hashPin,
  isPanicActive,
  isWebAuthnAvailable,
  normalizeLockConfig,
  redactPage,
  redactText,
  verifyPin,
} from './privacy';

const FAST = { iterations: 1000 };

describe('privacy: PIN и app-lock', () => {
  it('hashPin/verifyPin: верный PIN проходит, неверный — нет', async () => {
    const hash = await hashPin('1234', undefined, 1000);
    expect(hash).toMatch(/^pbkdf2\$sha256\$1000\$/);
    expect(await verifyPin('1234', hash)).toBe(true);
    expect(await verifyPin('0000', hash)).toBe(false);
    expect(await verifyPin('', hash)).toBe(false);
  });

  it('verifyPin с битым хешем возвращает false', async () => {
    expect(await verifyPin('1234', 'мусор')).toBe(false);
    expect(await verifyPin('1234', 'pbkdf2$sha256$abc$xx$yy')).toBe(false);
  });

  it('hashPin не принимает пустой PIN', async () => {
    await expect(hashPin('   ')).rejects.toThrow();
  });

  it('normalizeLockConfig выставляет значения по умолчанию и границы', () => {
    expect(normalizeLockConfig(undefined)).toEqual({ enabled: false, timeoutMs: 300000 });
    expect(normalizeLockConfig({ enabled: true, timeoutMs: 1 }).timeoutMs).toBe(15000);
    expect(normalizeLockConfig({ enabled: true, timeoutMs: 99999999999 }).timeoutMs).toBe(86400000);
    expect(normalizeLockConfig({ enabled: true, timeoutMs: 60000 })).toEqual({
      enabled: true,
      timeoutMs: 60000,
    });
  });
});

describe('privacy: шифрование текста и бэкапа', () => {
  it('encryptText/decryptText — roundtrip с кириллицей и разными солями', async () => {
    const env1 = await encryptText('Секретная заметка 🔐', 'пароль-1', FAST);
    const env2 = await encryptText('Секретная заметка 🔐', 'пароль-1', FAST);
    expect(env1.startsWith('itsenc1.')).toBe(true);
    expect(env1).not.toBe(env2); // случайные соль и IV
    expect(await decryptText(env1, 'пароль-1')).toBe('Секретная заметка 🔐');
  });

  it('неверный пароль и повреждённые данные дают ошибку', async () => {
    const env = await encryptText('текст', 'верный', FAST);
    await expect(decryptText(env, 'неверный')).rejects.toThrow(/Не удалось расшифровать/);
    await expect(decryptText('не конверт', 'верный')).rejects.toThrow(/Неверный формат/);
    await expect(decryptText('itsenc1.мусор', 'верный')).rejects.toThrow(/Повреждённый/);
  });

  it('encryptBackup/decryptBackup сохраняют набор файлов', async () => {
    const files = { 'pages/дом.md': '---\ntitle: Дом\n---\nТекст', 'sketches/a.json': '{}' };
    const env = await encryptBackup(files, 'бэкап-пароль', FAST);
    expect(await decryptBackup(env, 'бэкап-пароль')).toEqual(files);
    await expect(decryptBackup(env, 'чужой пароль')).rejects.toThrow();
  });

  it('пустая парольная фраза отклоняется', async () => {
    await expect(encryptText('x', '', FAST)).rejects.toThrow(/парольная фраза/);
  });
});

describe('privacy: WebAuthn-хелперы', () => {
  it('isWebAuthnAvailable проверяет наличие API', () => {
    expect(isWebAuthnAvailable(undefined)).toBe(false);
    expect(isWebAuthnAvailable({})).toBe(false);
    expect(
      isWebAuthnAvailable({
        PublicKeyCredential: function PublicKeyCredential() {},
        credentials: { create: () => {}, get: () => {} },
      }),
    ).toBe(true);
  });

  it('buildWebAuthnOptions формирует корректные publicKey-опции', () => {
    const o = buildWebAuthnOptions('Иван', 'example.com');
    expect(o.challenge).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(o.challenge.length).toBeGreaterThanOrEqual(40);
    expect(o.rp).toEqual({ name: 'itsnotes', id: 'example.com' });
    expect(o.user.name).toBe('Иван');
    expect(o.pubKeyCredParams.map((p) => p.alg)).toEqual([-7, -257]);
    expect(o.authenticatorSelection.authenticatorAttachment).toBe('platform');
    expect(o.timeout).toBe(60000);
    expect(o.challenge).not.toBe(buildWebAuthnOptions('Иван', 'example.com').challenge);
  });

  it('buildWebAuthnRequestOptions задаёт rpId и timeout', () => {
    const r = buildWebAuthnRequestOptions('example.com', { timeout: 30000 });
    expect(r.rpId).toBe('example.com');
    expect(r.timeout).toBe(30000);
    expect(r.userVerification).toBe('preferred');
  });
});

describe('privacy: тревожный режим', () => {
  it('состояние panic переключается', () => {
    let s = createPanicState();
    expect(isPanicActive(s)).toBe(false);
    s = activatePanic(s, new Date('2027-01-01T10:00:00Z'));
    expect(isPanicActive(s)).toBe(true);
    expect(s.activatedAt).toBe('2027-01-01T10:00:00.000Z');
    s = deactivatePanic(s);
    expect(isPanicActive(s)).toBe(false);
    expect(isPanicActive(null)).toBe(false);
  });

  it('redactText сохраняет длину и пробелы', () => {
    const out = redactText('Привет мир!');
    expect(out).toHaveLength('Привет мир!'.length);
    expect(out[6]).toBe(' ');
    expect(out).not.toContain('П');
  });

  it('redactPage скрывает заголовок, блоки, теги, свойства и комментарии', () => {
    const page: Page = {
      id: 'p1',
      title: 'Секретная',
      tags: ['работа'],
      properties: { Статус: 'Готово' },
      blocks: [
        { id: 'b1', type: 'p', text: 'Важный текст' },
        { id: 'b2', type: 'image', text: '', src: 'data:image/png;base64,AAA', caption: 'Скан паспорта' },
      ],
      comments: [{ id: 'c1', blockId: 'b1', quote: 'Важный', text: 'Уточнить', createdAt: '', replies: [{ id: 'r1', text: 'ответ', createdAt: '' }] }],
    };
    const r = redactPage(page);
    expect(r.title).not.toContain('Секретная');
    expect(r.tags).toEqual([]);
    expect(r.blocks[0].text).not.toContain('Важный');
    expect(r.blocks[1].src).toBe('');
    expect(r.blocks[1].caption).not.toContain('паспорт');
    expect(r.properties?.Статус).not.toBe('Готово');
    expect(r.comments?.[0].text).not.toContain('Уточнить');
    expect(r.comments?.[0].replies?.[0].text).not.toContain('ответ');
    // исходная страница не мутируется
    expect(page.blocks[0].text).toBe('Важный текст');
  });

  it('createPanicPolicy задаёт значения по умолчанию и переопределения', () => {
    expect(createPanicPolicy()).toEqual({
      hidePreviews: true,
      clearClipboard: true,
      lockApp: true,
      blockNetwork: false,
    });
    expect(createPanicPolicy({ blockNetwork: true, hidePreviews: false }).blockNetwork).toBe(true);
  });
});
