import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TOAST_DEFAULT_DURATION,
  TOAST_MAX,
  ToastStore,
  createToastStore,
  type Toast,
} from './toasts';

describe('ToastStore', () => {
  let store: ToastStore;

  beforeEach(() => {
    vi.useFakeTimers();
    store = createToastStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('createToastStore возвращает экземпляр ToastStore', () => {
    expect(store).toBeInstanceOf(ToastStore);
    expect(store.list()).toEqual([]);
  });

  it('push добавляет тост и уведомляет подписчика копией списка', () => {
    const seen: Toast[][] = [];
    store.subscribe((list) => seen.push(list));

    const toast = store.push('Сохранено');
    expect(toast.text).toBe('Сохранено');
    expect(typeof toast.id).toBe('string');
    expect(toast.id.length).toBeGreaterThan(0);
    expect(typeof toast.createdAt).toBe('number');

    expect(store.list()).toHaveLength(1);
    expect(store.list()[0]).toEqual(toast);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toHaveLength(1);
    expect(seen[0][0]).toEqual(toast);

    // Подписчик получил копию: её изменение не ломает внутреннее состояние.
    seen[0].pop();
    expect(store.list()).toHaveLength(1);
    expect(seen[0]).toHaveLength(0);
  });

  it('push по умолчанию создаёт тост вида info', () => {
    const toast = store.push('Заметка');
    expect(toast.kind).toBe('info');
  });

  it('push учитывает переданный вид тоста', () => {
    expect(store.push('Готово', { kind: 'success' }).kind).toBe('success');
    expect(store.push('Ошибка', { kind: 'error' }).kind).toBe('error');
    expect(store.list().map((t) => t.kind)).toEqual(['success', 'error']);
  });

  it('генерирует уникальные id для тостов без явного id', () => {
    const a = store.push('Первый');
    const b = store.push('Второй');
    expect(a.id).not.toBe(b.id);
    expect(store.list()).toHaveLength(2);
  });

  it('автоматически скрывает тост через 4000 мс', () => {
    expect(TOAST_DEFAULT_DURATION).toBe(4000);
    const listener = vi.fn();
    store.subscribe(listener);

    store.push('Скоро исчезну');
    expect(store.list()).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(3999);
    expect(store.list()).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(store.list()).toHaveLength(0);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls[1][0]).toEqual([]);
  });

  it('уважает пользовательскую длительность показа', () => {
    store.push('Быстрый', { durationMs: 1000 });
    vi.advanceTimersByTime(999);
    expect(store.list()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(store.list()).toHaveLength(0);
  });

  it('тост с durationMs: 0 остаётся навсегда до dismiss или clear', () => {
    const toast = store.push('Липкий', { durationMs: 0 });
    vi.advanceTimersByTime(60_000);
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0].id).toBe(toast.id);

    store.dismiss(toast.id);
    expect(store.list()).toHaveLength(0);
  });

  it('dismiss удаляет тост сразу, а таймер позже не срабатывает и не уведомляет', () => {
    const listener = vi.fn();
    store.subscribe(listener);

    const toast = store.push('Ошибка', { kind: 'error' });
    expect(listener).toHaveBeenCalledTimes(1);

    store.dismiss(toast.id);
    expect(store.list()).toHaveLength(0);
    expect(listener).toHaveBeenCalledTimes(2);

    expect(() => vi.advanceTimersByTime(5000)).not.toThrow();
    expect(listener).toHaveBeenCalledTimes(2);

    // Закрытие несуществующего тоста безопасно и не уведомляет.
    store.dismiss('нет-такого');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.list()).toHaveLength(0);
  });

  it('clear удаляет все тосты, сбрасывает таймеры и уведомляет один раз', () => {
    const listener = vi.fn();
    store.subscribe(listener);

    store.push('Один');
    store.push('Два');
    store.push('Три', { durationMs: 1000 });
    store.push('Липкий', { durationMs: 0 });
    expect(listener).toHaveBeenCalledTimes(4);
    expect(store.list()).toHaveLength(4);

    store.clear();
    expect(store.list()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(5);
    expect(listener.mock.calls[4][0]).toEqual([]);

    expect(() => vi.advanceTimersByTime(10_000)).not.toThrow();
    expect(listener).toHaveBeenCalledTimes(5);
    expect(store.list()).toEqual([]);

    // clear на пустом хранилище тоже уведомляет один раз.
    store.clear();
    expect(listener).toHaveBeenCalledTimes(6);
  });

  it('повторный push с тем же id заменяет существующий тост и его таймер', () => {
    const listener = vi.fn();
    store.subscribe(listener);

    store.push('Первое', { id: 'sync', durationMs: 4000 });
    vi.advanceTimersByTime(2000);
    store.push('Второе', { id: 'sync', durationMs: 4000 });

    expect(store.list()).toHaveLength(1);
    expect(store.list()[0].text).toBe('Второе');
    expect(store.list()[0].id).toBe('sync');
    expect(listener).toHaveBeenCalledTimes(2);

    // Старый таймер (сработал бы на 4000 мс) очищен — тост ещё на месте.
    vi.advanceTimersByTime(2000);
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0].text).toBe('Второе');

    // Новый таймер отсчитан от момента замены.
    vi.advanceTimersByTime(2000);
    expect(store.list()).toHaveLength(0);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('при превышении TOAST_MAX хранит последние 5 тостов, отбрасывая самые старые', () => {
    expect(TOAST_MAX).toBe(5);
    const listener = vi.fn();
    store.subscribe(listener);

    for (let i = 1; i <= 6; i += 1) store.push(`Тост ${i}`, { id: `id-${i}` });

    expect(store.list()).toHaveLength(TOAST_MAX);
    expect(store.list().map((t) => t.id)).toEqual(['id-2', 'id-3', 'id-4', 'id-5', 'id-6']);
    expect(store.list()[0].text).toBe('Тост 2');
    expect(listener).toHaveBeenCalledTimes(6);

    // Таймер вытесненного тоста очищен, срабатывают только оставшиеся 5.
    vi.advanceTimersByTime(4000);
    expect(store.list()).toHaveLength(0);
    expect(listener).toHaveBeenCalledTimes(11);
  });

  it('unsubscribe прекращает уведомления', () => {
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.push('До отписки');
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    store.push('После отписки');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.list()).toHaveLength(2);

    // Повторный вызов отписки безопасен.
    expect(() => unsubscribe()).not.toThrow();
  });

  it('работает с несколькими подписчиками независимо', () => {
    const first = vi.fn();
    const second = vi.fn();
    const unsubFirst = store.subscribe(first);
    store.subscribe(second);

    store.push('Обоим');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    unsubFirst();
    store.push('Только второму');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('list() возвращает копию: изменение массива не влияет на хранилище', () => {
    const toast = store.push('Неизменный');
    const first = store.list();
    const second = store.list();

    expect(first).not.toBe(second);

    first.pop();
    first.push({ ...toast, id: 'чужой', text: 'Подмена' });

    expect(store.list()).toHaveLength(1);
    expect(store.list()[0]).toEqual(toast);
    expect(store.list()).not.toBe(first);
  });
});
