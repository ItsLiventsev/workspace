import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  activatePanicMode,
  applyAutoLock,
  attemptsLeft,
  autoLockDeadline,
  completeUnlock,
  createAppLockConfig,
  createAppLockState,
  deactivatePanicMode,
  decryptNote,
  decryptVaultBackup,
  effectivePanicPolicy,
  encryptNote,
  encryptVaultBackup,
  hasPanicPin,
  hasPin,
  initialAppLockState,
  isEncryptedText,
  isLockConfigured,
  isLockedOut,
  isPanicMode,
  isValidPin,
  isValidPinHash,
  lockApp,
  lockOnBackground,
  lockoutDelayMs,
  lockoutRemainingMs,
  normalizeAppLockConfig,
  normalizePinInput,
  panicRedactPage,
  panicRedactText,
  parseAppLockConfig,
  pinValidationError,
  recordActivity,
  serializeAppLockConfig,
  setPanicPin,
  shouldAutoLock,
  unlockWithPin,
  type AppLockConfig,
} from './appLock';

const FAST = { iterations: 1000 };
const NOW = 1_800_000_000_000;

async function makeConfig(pin = '1234', extra: Partial<AppLockConfig> = {}): Promise<AppLockConfig> {
  const base = await createAppLockConfig(pin, { timeoutMs: 60_000, maxAttempts: 3, ...FAST });
  return { ...base, ...extra };
}

const page: Page = {
  id: 'p1',
  title: 'Секретная заметка',
  tags: ['работа'],
  blocks: [{ id: 'b1', type: 'p', text: 'Важный текст' }],
  comments: [{ id: 'c1', blockId: 'b1', quote: 'Важный', text: 'Уточнить', createdAt: '' }],
};

describe('appLock: конфиг и PIN', () => {
  it('normalizeAppLockConfig выставляет безопасные значения по умолчанию', () => {
    const c = normalizeAppLockConfig(undefined);
    expect(c).toEqual({
      enabled: false,
      timeoutMs: 300000,
      maxAttempts: 5,
      pinHash: '',
      biometric: false,
    });
  });

  it('normalizeAppLockConfig применяет границы таймаута и попыток и отбрасывает битые хеши', () => {
    const c = normalizeAppLockConfig({
      enabled: true,
      timeoutMs: 1,
      maxAttempts: 999,
      pinHash: 'мусор',
      panicPinHash: 'pbkdf2$sha256$1000$c2FsdA==$aGFzaA==',
      biometric: true,
    });
    expect(c.timeoutMs).toBe(15000);
    expect(c.maxAttempts).toBe(20);
    expect(c.enabled).toBe(true);
    expect(c.pinHash).toBe('');
    expect(c.panicPinHash).toBe('pbkdf2$sha256$1000$c2FsdA==$aGFzaA==');
    expect(c.biometric).toBe(true);
    expect(normalizeAppLockConfig({ timeoutMs: 99999999999, maxAttempts: 0 }).timeoutMs).toBe(86400000);
    expect(normalizeAppLockConfig({ maxAttempts: 0 }).maxAttempts).toBe(5);
  });

  it('сериализация/разбор конфига устойчивы к мусору', () => {
    const c = normalizeAppLockConfig({
      enabled: true,
      timeoutMs: 60000,
      maxAttempts: 4,
      pinHash: 'pbkdf2$sha256$1000$c2FsdA==$aGFzaA==',
    });
    expect(parseAppLockConfig(serializeAppLockConfig(c))).toEqual(c);
    expect(parseAppLockConfig('не json').enabled).toBe(false);
    expect(parseAppLockConfig(null).timeoutMs).toBe(300000);
  });

  it('isValidPinHash/hasPin/isLockConfigured проверяют формат и включённость', async () => {
    expect(isValidPinHash('pbkdf2$sha256$1000$c2FsdA==$aGFzaA==')).toBe(true);
    expect(isValidPinHash('pbkdf2$sha256$abc$xx$yy')).toBe(false);
    expect(isValidPinHash('')).toBe(false);
    const cfg = await makeConfig();
    expect(hasPin(cfg)).toBe(true);
    expect(isLockConfigured(cfg)).toBe(true);
    expect(isLockConfigured({ ...cfg, enabled: false })).toBe(false);
    expect(isLockConfigured({ ...cfg, pinHash: '' })).toBe(false);
  });

  it('normalizePinInput и валидация PIN (4–12 цифр)', () => {
    expect(normalizePinInput('12ab34-56789012345')).toBe('123456789012');
    expect(pinValidationError('')).toMatch(/Введите/);
    expect(pinValidationError('12a4')).toMatch(/цифр/);
    expect(pinValidationError('123')).toMatch(/короче/);
    expect(pinValidationError('1234567890123')).toMatch(/длиннее/);
    expect(pinValidationError('1234')).toBeNull();
    expect(isValidPin('000012')).toBe(true);
    expect(isValidPin('12')).toBe(false);
  });

  it('createAppLockConfig хеширует PIN и отклоняет некорректный', async () => {
    const cfg = await createAppLockConfig('4321', { timeoutMs: 60_000, maxAttempts: 4, ...FAST });
    expect(cfg.enabled).toBe(true);
    expect(cfg.timeoutMs).toBe(60000);
    expect(cfg.maxAttempts).toBe(4);
    expect(cfg.pinHash).toMatch(/^pbkdf2\$sha256\$1000\$/);
    await expect(createAppLockConfig('12', FAST)).rejects.toThrow(/короче/);
    await expect(createAppLockConfig('', FAST)).rejects.toThrow(/Введите/);
  });

  it('setPanicPin задаёт, убирает и не даёт совпасть с основным PIN', async () => {
    const cfg = await makeConfig('1234');
    await expect(setPanicPin(cfg, '1234', FAST.iterations)).rejects.toThrow(/совпадать/);
    await expect(setPanicPin(cfg, '12', FAST.iterations)).rejects.toThrow(/короче/);
    const withPanic = await setPanicPin(cfg, '9111', FAST.iterations);
    expect(hasPanicPin(withPanic)).toBe(true);
    const removed = await setPanicPin(withPanic, '');
    expect(hasPanicPin(removed)).toBe(false);
    expect(removed.pinHash).toBe(cfg.pinHash);
  });
});

describe('appLock: состояние и разблокировка', () => {
  it('initialAppLockState блокирует только при настроенной блокировке', async () => {
    const cfg = await makeConfig();
    expect(initialAppLockState(cfg, NOW).status).toBe('locked');
    expect(initialAppLockState({ ...cfg, enabled: false }, NOW).status).toBe('unlocked');
    expect(initialAppLockState({ ...cfg, pinHash: '' }, NOW).status).toBe('unlocked');
    expect(createAppLockState(NOW)).toMatchObject({
      status: 'unlocked',
      failedAttempts: 0,
      lockedUntil: 0,
      lastActivityAt: NOW,
    });
  });

  it('lockApp/completeUnlock переключают состояние и сбрасывают попытки', async () => {
    const state = lockApp(createAppLockState(NOW), NOW + 10);
    expect(state.status).toBe('locked');
    expect(state.lastActivityAt).toBe(NOW + 10);
    const unlocked = completeUnlock(
      { ...state, failedAttempts: 2, lockedUntil: NOW + 999 },
      NOW + 20,
    );
    expect(unlocked.status).toBe('unlocked');
    expect(unlocked.failedAttempts).toBe(0);
    expect(unlocked.lockedUntil).toBe(0);
    expect(unlocked.unlockedAt).toBe(NOW + 20);
    expect(unlocked.lastActivityAt).toBe(NOW + 20);
  });

  it('unlockWithPin: верный PIN разблокирует и сбрасывает счётчик', async () => {
    const cfg = await makeConfig('1234');
    const locked = initialAppLockState(cfg, NOW);
    const res = await unlockWithPin({ ...locked, failedAttempts: 2 }, cfg, '1234', NOW + 100);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.panic).toBe(false);
      expect(res.state.status).toBe('unlocked');
      expect(res.state.failedAttempts).toBe(0);
      expect(res.state.unlockedAt).toBe(NOW + 100);
    }
  });

  it('unlockWithPin: неверный PIN считает попытки, лимит включает задержку', async () => {
    const cfg = await makeConfig('1234');
    let state = initialAppLockState(cfg, NOW);

    const r1 = await unlockWithPin(state, cfg, '0000', NOW + 1);
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.reason).toBe('wrong');
      expect(r1.attemptsLeft).toBe(2);
      expect(r1.retryAfterMs).toBe(0);
      expect(r1.state.failedAttempts).toBe(1);
      expect(r1.state.lockedUntil).toBe(0);
    }
    state = r1.state;

    const r2 = await unlockWithPin(state, cfg, '1111', NOW + 2);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.attemptsLeft).toBe(1);
    state = r2.state;

    const r3 = await unlockWithPin(state, cfg, '2222', NOW + 3);
    expect(r3.ok).toBe(false);
    if (!r3.ok) {
      expect(r3.reason).toBe('wrong');
      expect(r3.attemptsLeft).toBe(0);
      expect(r3.retryAfterMs).toBe(30_000);
      expect(r3.state.lockedUntil).toBe(NOW + 3 + 30_000);
    }
    state = r3.state;
    expect(isLockedOut(state, NOW + 4)).toBe(true);
    expect(isLockedOut(state, NOW + 3 + 30_000)).toBe(false);
    expect(lockoutRemainingMs(state, NOW + 3 + 1_000)).toBe(29_000);

    // Во время задержки даже верный PIN отклоняется.
    const blocked = await unlockWithPin(state, cfg, '1234', NOW + 10_000);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.reason).toBe('locked-out');
      expect(blocked.retryAfterMs).toBe(20_003);
      expect(blocked.attemptsLeft).toBe(0);
      expect(blocked.state).toEqual(state);
    }

    // После окончания задержки верный PIN проходит.
    const later = await unlockWithPin(state, cfg, '1234', NOW + 3 + 30_000);
    expect(later.ok).toBe(true);
    expect(later.state.failedAttempts).toBe(0);
  });

  it('lockoutDelayMs растёт экспоненциально и ограничен сверху', () => {
    expect(lockoutDelayMs(2, 3)).toBe(0);
    expect(lockoutDelayMs(3, 3)).toBe(30_000);
    expect(lockoutDelayMs(4, 3)).toBe(60_000);
    expect(lockoutDelayMs(5, 3)).toBe(120_000);
    expect(lockoutDelayMs(100, 3)).toBe(30 * 60_000);
    expect(lockoutDelayMs(5, 0)).toBe(30_000);
    expect(attemptsLeft({ ...normalizeAppLockConfig({ maxAttempts: 3 }) }, { ...createAppLockState(NOW), failedAttempts: 4 })).toBe(0);
  });

  it('пустой PIN и отсутствие PIN не считаются неудачной попыткой', async () => {
    const cfg = await makeConfig('1234');
    const locked = initialAppLockState(cfg, NOW);
    const empty = await unlockWithPin(locked, cfg, '   ', NOW + 1);
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.reason).toBe('empty');
      expect(empty.attemptsLeft).toBe(3);
      expect(empty.state).toEqual(locked);
    }
    const noPin = await unlockWithPin(locked, { ...cfg, pinHash: '' }, '1234', NOW + 1);
    expect(noPin.ok).toBe(false);
    if (!noPin.ok) expect(noPin.reason).toBe('no-pin');
  });

  it('lockOnBackground блокирует только при включённой настроенной блокировке', async () => {
    const cfg = await makeConfig('1234');
    const unlocked = completeUnlock(initialAppLockState(cfg, NOW), NOW);
    const locked = lockOnBackground(unlocked, cfg, NOW + 5);
    expect(locked.status).toBe('locked');
    expect(lockOnBackground(unlocked, { ...cfg, enabled: false }, NOW + 5).status).toBe('unlocked');
    expect(lockOnBackground(locked, cfg, NOW + 6)).toBe(locked);
  });
});

describe('appLock: авто-блокировка по бездействию', () => {
  it('autoLockDeadline/shouldAutoLock считают по timestamp', async () => {
    const cfg = await makeConfig('1234', { timeoutMs: 60_000 });
    const unlocked = completeUnlock(initialAppLockState(cfg, NOW), NOW);
    expect(autoLockDeadline(unlocked, cfg)).toBe(NOW + 60_000);
    expect(shouldAutoLock(unlocked, cfg, NOW + 59_999)).toBe(false);
    expect(shouldAutoLock(unlocked, cfg, NOW + 60_000)).toBe(true);
    expect(applyAutoLock(unlocked, cfg, NOW + 59_999).status).toBe('unlocked');
    const locked = applyAutoLock(unlocked, cfg, NOW + 60_000);
    expect(locked.status).toBe('locked');
    expect(autoLockDeadline(locked, cfg)).toBeNull();
    // Выключенная блокировка не срабатывает.
    expect(shouldAutoLock(unlocked, { ...cfg, enabled: false }, NOW + 999_999)).toBe(false);
  });

  it('recordActivity отодвигает дедлайн и не действует для заблокированного', async () => {
    const cfg = await makeConfig('1234', { timeoutMs: 60_000 });
    const unlocked = completeUnlock(initialAppLockState(cfg, NOW), NOW);
    const active = recordActivity(unlocked, NOW + 40_000);
    expect(active.lastActivityAt).toBe(NOW + 40_000);
    expect(shouldAutoLock(active, cfg, NOW + 60_000)).toBe(false);
    expect(shouldAutoLock(active, cfg, NOW + 100_000)).toBe(true);
    // Время назад не откатывает активность.
    expect(recordActivity(active, NOW + 10).lastActivityAt).toBe(NOW + 40_000);
    const locked = lockApp(active, NOW + 50_000);
    expect(recordActivity(locked, NOW + 90_000)).toBe(locked);
  });
});

describe('appLock: тревожный PIN и panic-режим', () => {
  it('тревожный PIN разблокирует с активным panic-режимом', async () => {
    const base = await makeConfig('1234');
    const cfg = await setPanicPin(base, '9111', FAST.iterations);
    const locked = initialAppLockState(cfg, NOW);
    const res = await unlockWithPin(locked, cfg, '9111', NOW + 5);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.panic).toBe(true);
      expect(res.state.status).toBe('unlocked');
      expect(isPanicMode(res.state)).toBe(true);
      expect(res.state.panic.activatedAt).toBe(new Date(NOW + 5).toISOString());
    }
    // Обычный PIN после этого не «выключает» panic сам по себе.
    const again = await unlockWithPin((res as { state: typeof locked }).state, cfg, '1234', NOW + 10);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.panic).toBe(true);
  });

  it('activatePanicMode блокирует приложение, deactivatePanicMode снимает режим', async () => {
    const cfg = await makeConfig('1234');
    let state = completeUnlock(initialAppLockState(cfg, NOW), NOW);
    state = activatePanicMode(state, NOW + 100);
    expect(state.status).toBe('locked');
    expect(isPanicMode(state)).toBe(true);
    expect(state.panic.activatedAt).toBe(new Date(NOW + 100).toISOString());
    state = deactivatePanicMode(state);
    expect(isPanicMode(state)).toBe(false);
    expect(state.panic.activatedAt).toBeUndefined();
  });

  it('panicRedactPage/panicRedactText скрывают данные только в panic-режиме', async () => {
    const cfg = await makeConfig('1234');
    const normal = completeUnlock(initialAppLockState(cfg, NOW), NOW);
    expect(panicRedactPage(page, normal)).toBe(page);
    expect(panicRedactText('Привет', normal)).toBe('Привет');
    const panic = activatePanicMode(normal, NOW + 1);
    const red = panicRedactPage(page, panic);
    expect(red.title).not.toContain('Секретная');
    expect(red.blocks[0].text).not.toContain('Важный');
    expect(red.tags).toEqual([]);
    expect(red.comments?.[0].text).not.toContain('Уточнить');
    expect(panicRedactText('Привет мир', panic)).toHaveLength('Привет мир'.length);
    expect(panicRedactText('Привет мир', panic)).not.toContain('П');
    // исходная страница не мутируется
    expect(page.title).toBe('Секретная заметка');
  });

  it('effectivePanicPolicy: полный набор в panic, всё выключено вне panic', async () => {
    const cfg = await makeConfig('1234');
    const normal = completeUnlock(initialAppLockState(cfg, NOW), NOW);
    expect(effectivePanicPolicy(normal)).toEqual({
      hidePreviews: false,
      clearClipboard: false,
      lockApp: false,
      blockNetwork: false,
    });
    expect(effectivePanicPolicy(activatePanicMode(normal, NOW + 1))).toEqual({
      hidePreviews: true,
      clearClipboard: true,
      lockApp: true,
      blockNetwork: false,
    });
    expect(effectivePanicPolicy(null).hidePreviews).toBe(false);
  });
});

describe('appLock: шифрование заметки и бэкапа', () => {
  it('encryptNote/decryptNote — roundtrip, неверный пароль и чужая структура отклоняются', async () => {
    const env = await encryptNote(page, 'пароль-заметки', FAST);
    expect(isEncryptedText(env)).toBe(true);
    expect(isEncryptedText('обычный текст')).toBe(false);
    expect(isEncryptedText(null)).toBe(false);
    expect(await decryptNote(env, 'пароль-заметки')).toEqual(page);
    await expect(decryptNote(env, 'чужой')).rejects.toThrow(/расшифровать/);
    await expect(decryptNote('не конверт', 'пароль-заметки')).rejects.toThrow(/формат/);
  });

  it('decryptNote отклоняет конверт с корректным паролем, но без структуры страницы', async () => {
    const { encryptText } = await import('./privacy');
    const env = await encryptText(JSON.stringify({ v: 1, kind: 'something-else' }), 'p', FAST);
    await expect(decryptNote(env, 'p')).rejects.toThrow(/Повреждённая заметка/);
    const badPage = await encryptText(
      JSON.stringify({ v: 1, kind: 'itsnotes-note', page: { id: 'x', title: 't', blocks: 'нет', tags: [] } }),
      'p',
      FAST,
    );
    await expect(decryptNote(badPage, 'p')).rejects.toThrow(/Повреждённая заметка/);
  });

  it('encryptVaultBackup/decryptVaultBackup — roundtrip', async () => {
    const files = { 'pages/дом.md': '---\ntitle: Дом\n---\nТекст', 'sketches/a.json': '{}' };
    const env = await encryptVaultBackup(files, 'бэкап-пароль', FAST);
    expect(env.startsWith('itsenc1.')).toBe(true);
    expect(await decryptVaultBackup(env, 'бэкап-пароль')).toEqual(files);
    await expect(decryptVaultBackup(env, 'чужой')).rejects.toThrow();
  });
});
