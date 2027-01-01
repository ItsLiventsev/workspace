import { describe, expect, it } from 'vitest';
import {
  buildShareData,
  canDragWithPointer,
  classifySwipe,
  createBackStack,
  detectCapabilities,
  isContentUri,
  isTouchDragStart,
  normalizeVaultPath,
  parseLifecycleEvent,
  parseNativeShare,
  parseSharePayload,
  safeJoinVault,
  shouldAutoClearClipboard,
} from './platform';

describe('platform: шеринг', () => {
  it('buildShareData обрезает и добавляет url', () => {
    expect(buildShareData({ title: '  Заметка  ', text: '  Текст  ', url: 'https://example.com' })).toEqual({
      title: 'Заметка',
      text: 'Текст\nhttps://example.com',
    });
    expect(buildShareData({})).toEqual({ title: 'itsnotes', text: '' });
    expect(buildShareData({ text: 'https://a.ru', url: 'https://a.ru' }).text).toBe('https://a.ru');
  });

  it('parseSharePayload разбирает строку и объект', () => {
    expect(parseSharePayload('Текст заметки\nhttps://example.com')).toEqual({
      text: 'Текст заметки',
      url: 'https://example.com',
    });
    expect(parseSharePayload({ title: ' T ', text: 'x', url: 'https://e.ru' })).toEqual({
      title: 'T',
      text: 'x',
      url: 'https://e.ru',
    });
    expect(parseSharePayload(null)).toEqual({});
  });
});

describe('platform: нативные события Android', () => {
  it('parseNativeShare разбирает JSON-строку и объект, отбрасывает пустое', () => {
    expect(parseNativeShare('{"title":"Статья","text":"Текст заметки"}')).toEqual({
      title: 'Статья',
      text: 'Текст заметки',
    });
    expect(parseNativeShare({ text: 'https://example.com' })).toEqual({ text: 'https://example.com' });
    expect(parseNativeShare('null')).toBeNull();
    expect(parseNativeShare('')).toBeNull();
    expect(parseNativeShare('не json')).toBeNull();
    expect(parseNativeShare({ title: 'только заголовок' })).toBeNull();
    expect(parseNativeShare({ text: '   ' })).toBeNull();
    expect(parseNativeShare(null)).toBeNull();
  });

  it('parseLifecycleEvent разбирает pause/resume и нормализует числа', () => {
    expect(parseLifecycleEvent({ event: 'pause', at: 1000, awayMs: 0 })).toEqual({
      event: 'pause',
      at: 1000,
      awayMs: 0,
    });
    expect(parseLifecycleEvent({ event: 'resume', at: '1500', awayMs: 500 })).toEqual({
      event: 'resume',
      at: 1500,
      awayMs: 500,
    });
    expect(parseLifecycleEvent({ event: 'resume', at: 'abc', awayMs: -5 })).toEqual({
      event: 'resume',
      at: 0,
      awayMs: 0,
    });
    expect(parseLifecycleEvent({ event: 'other' })).toBeNull();
    expect(parseLifecycleEvent(null)).toBeNull();
    expect(parseLifecycleEvent('pause')).toBeNull();
  });
});

describe('platform: SAF-пути', () => {
  it('isContentUri распознаёт content://', () => {
    expect(isContentUri('content://com.android.externalstorage/…')).toBe(true);
    expect(isContentUri('  CONTENT://x')).toBe(true);
    expect(isContentUri('/storage/emulated/0/notes.md')).toBe(false);
  });

  it('normalizeVaultPath чистит слеши, точки и ..', () => {
    expect(normalizeVaultPath('\\pages\\..\\pages\\дом.md')).toBe('pages/дом.md');
    expect(normalizeVaultPath('/a//b/./c/')).toBe('a/b/c');
    expect(normalizeVaultPath('../../x')).toBe('x');
  });

  it('safeJoinVault не выпускает за пределы корня', () => {
    expect(safeJoinVault('vault', 'pages/дом.md')).toBe('vault/pages/дом.md');
    expect(safeJoinVault('vault/sub', '../pages/дом.md')).toBe('vault/pages/дом.md');
    expect(safeJoinVault('vault', '../секрет.txt')).toBeNull();
    expect(safeJoinVault('vault', '..\\..\\секрет.txt')).toBeNull();
  });
});

describe('platform: буфер и back-жест', () => {
  it('shouldAutoClearClipboard срабатывает только после задержки', () => {
    expect(shouldAutoClearClipboard(1000, 30999)).toBe(false);
    expect(shouldAutoClearClipboard(1000, 31000)).toBe(true);
    expect(shouldAutoClearClipboard(0, 999999)).toBe(false);
    expect(shouldAutoClearClipboard(5000, 4000)).toBe(false);
    expect(shouldAutoClearClipboard(1000, 6000, 5000)).toBe(true);
  });

  it('createBackStack работает как LIFO и поддерживает отписку', () => {
    const stack = createBackStack();
    const calls: string[] = [];
    const h1 = () => calls.push('первый');
    const h2 = () => calls.push('второй');
    const unsub = stack.push(h1);
    stack.push(h2);
    expect(stack.size()).toBe(2);
    expect(stack.current()).toBe(h2);
    expect(stack.pop()).toBe(true);
    expect(calls).toEqual(['второй']);
    expect(stack.size()).toBe(1);
    // Отписка снимает оставшийся обработчик — стек пуст.
    unsub();
    expect(stack.size()).toBe(0);
    expect(stack.pop()).toBe(false);
    expect(stack.current()).toBeUndefined();
  });

  it('отписка из середины стека не трогает остальные обработчики', () => {
    const stack = createBackStack();
    const calls: string[] = [];
    const unsubA = stack.push(() => calls.push('a'));
    stack.push(() => calls.push('b'));
    stack.push(() => calls.push('c'));
    unsubA();
    expect(stack.size()).toBe(2);
    expect(stack.pop()).toBe(true);
    expect(stack.pop()).toBe(true);
    expect(calls).toEqual(['c', 'b']);
    expect(stack.pop()).toBe(false);
  });
});

describe('platform: жесты и возможности', () => {
  it('classifySwipe определяет направление по порогу', () => {
    expect(classifySwipe(100, 10)).toBe('right');
    expect(classifySwipe(-100, 10)).toBe('left');
    expect(classifySwipe(5, 80)).toBe('down');
    expect(classifySwipe(5, -80)).toBe('up');
    expect(classifySwipe(10, 10)).toBeNull();
  });

  it('isTouchDragStart и canDragWithPointer', () => {
    expect(isTouchDragStart({ x: 0, y: 0 }, { x: 3, y: 3 })).toBe(false);
    expect(isTouchDragStart({ x: 0, y: 0 }, { x: 6, y: 0 })).toBe(true);
    expect(canDragWithPointer('touch')).toBe(true);
    expect(canDragWithPointer('pen')).toBe(true);
    expect(canDragWithPointer('mouse')).toBe(true);
    expect(canDragWithPointer('unknown')).toBe(false);
  });

  it('detectCapabilities определяет возможности среды', () => {
    const caps = detectCapabilities({
      navigator: {
        share: () => {},
        clipboard: {},
        credentials: {},
        serviceWorker: {},
      },
      window: { showSaveFilePicker: () => {}, visualViewport: {} },
    });
    expect(caps).toEqual({
      webShare: true,
      clipboard: true,
      webAuthn: true,
      serviceWorker: true,
      fileSystemAccess: true,
      safeArea: true,
    });
    expect(detectCapabilities({})).toEqual({
      webShare: false,
      clipboard: false,
      webAuthn: false,
      serviceWorker: false,
      fileSystemAccess: false,
      safeArea: false,
    });
  });
});
