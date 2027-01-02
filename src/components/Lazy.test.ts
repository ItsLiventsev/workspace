import { describe, expect, it } from 'vitest';
import { createLazyLoader } from './Lazy';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createLazyLoader', () => {
  it('грузит, кэширует и возвращает компонент, не грузя повторно', async () => {
    const Fake = () => null;
    let calls = 0;
    const loader = createLazyLoader(async () => {
      calls += 1;
      return { Fake } as Record<string, unknown>;
    }, 'Fake');
    expect(loader.peek()).toBeNull();
    await expect(loader.load()).resolves.toBe(Fake);
    expect(loader.peek()).toBe(Fake);
    await expect(loader.load()).resolves.toBe(Fake);
    expect(calls).toBe(1);
  });

  it('дедуплицирует параллельные загрузки', async () => {
    const d = deferred<Record<string, unknown>>();
    let calls = 0;
    const loader = createLazyLoader(async () => {
      calls += 1;
      return d.promise;
    }, 'Fake');
    const first = loader.load();
    const second = loader.load();
    const third = loader.load();
    expect(calls).toBe(1);
    expect(first).toBe(second);
    expect(second).toBe(third);
    d.resolve({ Fake: () => null } as Record<string, unknown>);
    await expect(first).resolves.toBeDefined();
    expect(calls).toBe(1);
  });

  it('ошибка загрузки отклоняет промис, не кэшируется и позволяет повторить', async () => {
    let calls = 0;
    let shouldFail = true;
    const Fake = () => null;
    const loader = createLazyLoader(async () => {
      calls += 1;
      if (shouldFail) throw new Error('boom');
      return { Fake } as Record<string, unknown>;
    }, 'Fake');
    await expect(loader.load()).rejects.toThrow('boom');
    expect(loader.peek()).toBeNull();
    shouldFail = false;
    await expect(loader.load()).resolves.toBe(Fake);
    expect(calls).toBe(2);
  });

  it('бросает, если экспорт отсутствует, и позволяет повторить', async () => {
    let calls = 0;
    const loader = createLazyLoader(async () => {
      calls += 1;
      return { SomethingElse: () => null } as Record<string, unknown>;
    }, 'Missing');
    await expect(loader.load()).rejects.toThrow('Lazy component "Missing" not found');
    await expect(loader.load()).rejects.toThrow('Lazy component "Missing" not found');
    expect(calls).toBe(2);
    expect(loader.peek()).toBeNull();
  });

  it('второй вызов после успешной загрузки сразу отдаёт закэшированное значение', async () => {
    const Fake = () => null;
    let calls = 0;
    const loader = createLazyLoader(async () => {
      calls += 1;
      return { Fake } as Record<string, unknown>;
    }, 'Fake');
    const first = loader.load();
    await expect(first).resolves.toBe(Fake);
    const later = loader.load();
    expect(later).not.toBe(first);
    await expect(later).resolves.toBe(Fake);
    expect(calls).toBe(1);
  });
});
